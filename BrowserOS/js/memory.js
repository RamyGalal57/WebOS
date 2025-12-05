/**
 * Virtual Memory Manager
 * Implements memory allocation, paging simulation, and garbage collection
 */

class MemoryManager {
    constructor(totalMemory) {
        this.totalMemory = totalMemory;
        this.usedMemory = 0;

        // Memory regions
        this.regions = new Map();

        // Page table simulation
        this.pageSize = 4096; // 4KB pages
        this.pageTable = new Map();

        // Free list for allocation
        this.freeList = [{
            start: 0,
            size: totalMemory
        }];

        // Memory statistics
        this.stats = {
            allocations: 0,
            frees: 0,
            peakUsage: 0
        };
    }

    /**
     * Allocate memory for a process or resource
     * Uses first-fit algorithm
     */
    allocate(name, size) {
        // Align size to page boundary
        const alignedSize = Math.ceil(size / this.pageSize) * this.pageSize;

        // Find suitable free block
        for (let i = 0; i < this.freeList.length; i++) {
            const block = this.freeList[i];

            if (block.size >= alignedSize) {
                const region = {
                    id: this.generateRegionId(),
                    name: name,
                    start: block.start,
                    size: alignedSize,
                    allocated: Date.now(),
                    pages: [],
                    data: new ArrayBuffer(alignedSize)
                };

                // Create pages
                const pageCount = alignedSize / this.pageSize;
                for (let p = 0; p < pageCount; p++) {
                    const pageId = this.generatePageId();
                    region.pages.push(pageId);
                    this.pageTable.set(pageId, {
                        regionId: region.id,
                        offset: p * this.pageSize,
                        present: true,
                        dirty: false,
                        accessed: false
                    });
                }

                // Update free list
                if (block.size === alignedSize) {
                    this.freeList.splice(i, 1);
                } else {
                    block.start += alignedSize;
                    block.size -= alignedSize;
                }

                // Store region
                this.regions.set(region.id, region);

                // Update statistics
                this.usedMemory += alignedSize;
                this.stats.allocations++;
                this.stats.peakUsage = Math.max(this.stats.peakUsage, this.usedMemory);

                return region;
            }
        }

        // No suitable block found
        return null;
    }

    /**
     * Free allocated memory
     */
    free(region) {
        if (!region || !this.regions.has(region.id)) {
            return false;
        }

        // Remove pages from page table
        for (const pageId of region.pages) {
            this.pageTable.delete(pageId);
        }

        // Add back to free list
        this.freeList.push({
            start: region.start,
            size: region.size
        });

        // Coalesce adjacent free blocks
        this.coalesceFreeList();

        // Remove region
        this.regions.delete(region.id);

        // Update statistics
        this.usedMemory -= region.size;
        this.stats.frees++;

        return true;
    }

    /**
     * Fork memory region for process duplication
     * Implements copy-on-write semantics
     */
    fork(parentRegion) {
        if (!parentRegion) return null;

        const childRegion = {
            id: this.generateRegionId(),
            name: parentRegion.name + '_fork',
            start: parentRegion.start,
            size: parentRegion.size,
            allocated: Date.now(),
            pages: [],
            data: parentRegion.data.slice(0), // Actual copy
            cow: true // Copy-on-write flag
        };

        // Create new pages pointing to parent data
        for (const parentPageId of parentRegion.pages) {
            const parentPage = this.pageTable.get(parentPageId);
            const childPageId = this.generatePageId();

            childRegion.pages.push(childPageId);
            this.pageTable.set(childPageId, {
                regionId: childRegion.id,
                offset: parentPage.offset,
                present: true,
                dirty: false,
                accessed: false,
                cow: true,
                cowSource: parentPageId
            });
        }

        this.regions.set(childRegion.id, childRegion);

        // Note: In true COW, we wouldn't copy data until write
        // This is a simplified implementation
        this.usedMemory += childRegion.size;

        return childRegion;
    }

    /**
     * Extend heap (brk system call)
     */
    brk(region, newEnd) {
        if (!region) return { error: 'ENOMEM' };

        const currentEnd = region.start + region.size;

        if (newEnd <= currentEnd) {
            return { addr: currentEnd };
        }

        const extension = newEnd - currentEnd;
        const alignedExtension = Math.ceil(extension / this.pageSize) * this.pageSize;

        // Try to extend the region
        const extended = this.extendRegion(region, alignedExtension);

        if (extended) {
            return { addr: region.start + region.size };
        }

        return { error: 'ENOMEM' };
    }

    /**
     * Memory map (mmap system call)
     */
    mmap(region, length, prot, flags) {
        const alignedLength = Math.ceil(length / this.pageSize) * this.pageSize;

        const mapping = this.allocate('mmap', alignedLength);

        if (!mapping) {
            return { error: 'ENOMEM' };
        }

        mapping.prot = prot;
        mapping.flags = flags;

        return { addr: mapping.start, length: alignedLength };
    }

    /**
     * Unmap memory region
     */
    munmap(region, addr, length) {
        // Find the mapping at this address
        for (const [id, r] of this.regions) {
            if (r.start === addr) {
                this.free(r);
                return { success: true };
            }
        }
        return { error: 'EINVAL' };
    }

    /**
     * Extend an existing region
     */
    extendRegion(region, additionalSize) {
        const currentEnd = region.start + region.size;

        // Find adjacent free block
        for (let i = 0; i < this.freeList.length; i++) {
            const block = this.freeList[i];

            if (block.start === currentEnd && block.size >= additionalSize) {
                // Extend region
                region.size += additionalSize;

                // Create new pages
                const newPageCount = additionalSize / this.pageSize;
                for (let p = 0; p < newPageCount; p++) {
                    const pageId = this.generatePageId();
                    region.pages.push(pageId);
                    this.pageTable.set(pageId, {
                        regionId: region.id,
                        offset: region.size - additionalSize + (p * this.pageSize),
                        present: true,
                        dirty: false,
                        accessed: false
                    });
                }

                // Update free block
                if (block.size === additionalSize) {
                    this.freeList.splice(i, 1);
                } else {
                    block.start += additionalSize;
                    block.size -= additionalSize;
                }

                this.usedMemory += additionalSize;
                return true;
            }
        }

        return false;
    }

    /**
     * Coalesce adjacent free blocks
     */
    coalesceFreeList() {
        this.freeList.sort((a, b) => a.start - b.start);

        let i = 0;
        while (i < this.freeList.length - 1) {
            const current = this.freeList[i];
            const next = this.freeList[i + 1];

            if (current.start + current.size === next.start) {
                current.size += next.size;
                this.freeList.splice(i + 1, 1);
            } else {
                i++;
            }
        }
    }

    /**
     * Read from memory
     */
    read(region, offset, size) {
        if (!region || offset + size > region.size) {
            return null;
        }

        const view = new Uint8Array(region.data, offset, size);
        return new Uint8Array(view);
    }

    /**
     * Write to memory
     */
    write(region, offset, data) {
        if (!region || offset + data.length > region.size) {
            return false;
        }

        const view = new Uint8Array(region.data, offset, data.length);
        view.set(data);

        // Mark affected pages as dirty
        const startPage = Math.floor(offset / this.pageSize);
        const endPage = Math.floor((offset + data.length) / this.pageSize);

        for (let p = startPage; p <= endPage; p++) {
            const pageId = region.pages[p];
            if (pageId) {
                const page = this.pageTable.get(pageId);
                if (page) {
                    page.dirty = true;
                    page.accessed = true;
                }
            }
        }

        return true;
    }

    generateRegionId() {
        return 'region_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    generatePageId() {
        return 'page_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    getUsedMemory() {
        return this.usedMemory;
    }

    getStats() {
        return {
            totalMemory: this.totalMemory,
            usedMemory: this.usedMemory,
            freeMemory: this.totalMemory - this.usedMemory,
            regionCount: this.regions.size,
            pageCount: this.pageTable.size,
            ...this.stats
        };
    }

    /**
     * Garbage collection - clean up orphaned memory
     */
    gc() {
        let cleaned = 0;

        for (const [id, region] of this.regions) {
            // Check if region is orphaned (no process owns it)
            // This would integrate with process table
            if (region.orphaned) {
                this.free(region);
                cleaned++;
            }
        }

        return cleaned;
    }
}