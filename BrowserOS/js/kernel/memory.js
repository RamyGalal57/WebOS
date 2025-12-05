/**
 * Memory Block Structure
 */
class MemoryBlock {
    constructor(address, size) {
        this.address = address;
        this.size = size;
        this.allocated = false;
        this.processId = null;
        this.data = null;
    }
}

/**
 * Memory Manager - Handles virtual memory allocation
 */
class MemoryManager {
    constructor(totalMemory) {
        this.totalMemory = totalMemory;
        this.pageSize = 4096; // 4KB pages
        this.pages = new Map();
        this.freeList = [];
        this.allocatedBlocks = new Map();
        this.processMemory = new Map(); // PID -> allocated addresses

        // Memory statistics
        this.stats = {
            totalAllocated: 0,
            totalFree: totalMemory,
            allocationCount: 0,
            freeCount: 0,
            peakUsage: 0
        };
    }

    async initialize() {
        // Initialize page table
        const numPages = Math.floor(this.totalMemory / this.pageSize);

        for (let i = 0; i < numPages; i++) {
            const address = i * this.pageSize;
            this.freeList.push(address);
            this.pages.set(address, {
                index: i,
                allocated: false,
                processId: null,
                permissions: 'rwx'
            });
        }

        console.log(`[MemoryManager] Initialized ${numPages} pages (${this._formatBytes(this.totalMemory)} total)`);
    }

    /**
     * Allocate memory block
     */
    async allocate(size, processId = null) {
        const pagesNeeded = Math.ceil(size / this.pageSize);

        if (pagesNeeded > this.freeList.length) {
            throw new Error(`Out of memory: requested ${this._formatBytes(size)}, available ${this._formatBytes(this.freeList.length * this.pageSize)}`);
        }

        // Allocate contiguous pages
        const allocatedPages = [];
        const startAddress = this.freeList[0];

        for (let i = 0; i < pagesNeeded; i++) {
            const address = this.freeList.shift();
            const page = this.pages.get(address);
            page.allocated = true;
            page.processId = processId;
            allocatedPages.push(address);
        }

        // Create memory block
        const block = new MemoryBlock(startAddress, pagesNeeded * this.pageSize);
        block.allocated = true;
        block.processId = processId;
        block.data = new ArrayBuffer(pagesNeeded * this.pageSize);

        this.allocatedBlocks.set(startAddress, block);

        // Track process memory
        if (processId) {
            if (!this.processMemory.has(processId)) {
                this.processMemory.set(processId, []);
            }
            this.processMemory.get(processId).push(startAddress);
        }

        // Update stats
        this.stats.totalAllocated += block.size;
        this.stats.totalFree -= block.size;
        this.stats.allocationCount++;
        this.stats.peakUsage = Math.max(this.stats.peakUsage, this.stats.totalAllocated);

        return {
            address: startAddress,
            size: block.size,
            buffer: block.data
        };
    }

    /**
     * Allocate memory for specific process
     */
    async allocateForProcess(processId, size) {
        return this.allocate(size, processId);
    }

    /**
     * Free memory block
     */
    async free(address) {
        const block = this.allocatedBlocks.get(address);
        if (!block) {
            throw new Error(`Invalid memory address: ${address}`);
        }

        const pagesCount = block.size / this.pageSize;

        // Free pages
        for (let i = 0; i < pagesCount; i++) {
            const pageAddress = address + (i * this.pageSize);
            const page = this.pages.get(pageAddress);

            if (page) {
                page.allocated = false;
                page.processId = null;
                this.freeList.push(pageAddress);
            }
        }

        // Remove process memory tracking
        if (block.processId) {
            const processAddresses = this.processMemory.get(block.processId);
            if (processAddresses) {
                const index = processAddresses.indexOf(address);
                if (index > -1) {
                    processAddresses.splice(index, 1);
                }
            }
        }

        // Update stats
        this.stats.totalAllocated -= block.size;
        this.stats.totalFree += block.size;
        this.stats.freeCount++;

        // Remove block
        this.allocatedBlocks.delete(address);

        // Clear data
        block.data = null;
    }

    /**
     * Free all memory for a process
     */
    async freeForProcess(processId, address = null) {
        if (address !== null) {
            const block = this.allocatedBlocks.get(address);
            if (block && block.processId === processId) {
                await this.free(address);
            }
            return;
        }

        // Free all process memory
        const addresses = this.processMemory.get(processId) || [];
        for (const addr of [...addresses]) {
            await this.free(addr);
        }
        this.processMemory.delete(processId);
    }

    /**
     * Read from memory
     */
    read(address, offset, size) {
        const block = this._findBlock(address);
        if (!block) {
            throw new Error(`Invalid memory read at address ${address}`);
        }

        const view = new Uint8Array(block.data);
        return view.slice(offset, offset + size);
    }

    /**
     * Write to memory
     */
    write(address, offset, data) {
        const block = this._findBlock(address);
        if (!block) {
            throw new Error(`Invalid memory write at address ${address}`);
        }

        const view = new Uint8Array(block.data);
        const dataArray = new Uint8Array(data);

        for (let i = 0; i < dataArray.length; i++) {
            view[offset + i] = dataArray[i];
        }
    }

    /**
     * Find block containing address
     */
    _findBlock(address) {
        for (const [startAddr, block] of this.allocatedBlocks) {
            if (address >= startAddr && address < startAddr + block.size) {
                return block;
            }
        }
        return null;
    }

    /**
     * Get memory statistics
     */
    getStats() {
        return {
            ...this.stats,
            totalMemory: this.totalMemory,
            usagePercent: ((this.stats.totalAllocated / this.totalMemory) * 100).toFixed(2),
            freePages: this.freeList.length,
            totalPages: Math.floor(this.totalMemory / this.pageSize)
        };
    }

    /**
     * Memory dump for debugging
     */
    dump() {
        console.log('=== Memory Dump ===');
        console.log(`Total: ${this._formatBytes(this.totalMemory)}`);
        console.log(`Allocated: ${this._formatBytes(this.stats.totalAllocated)}`);
        console.log(`Free: ${this._formatBytes(this.stats.totalFree)}`);
        console.log(`\nAllocated Blocks:`);

        for (const [addr, block] of this.allocatedBlocks) {
            console.log(`  ${addr.toString(16)}: ${this._formatBytes(block.size)} (PID: ${block.processId})`);
        }
    }

    /**
     * Format bytes to human readable
     */
    _formatBytes(bytes) {
        const units = ['B', 'KB', 'MB', 'GB'];
        let size = bytes;
        let unitIndex = 0;

        while (size >= 1024 && unitIndex < units.length - 1) {
            size /= 1024;
            unitIndex++;
        }

        return `${size.toFixed(2)} ${units[unitIndex]}`;
    }
}
