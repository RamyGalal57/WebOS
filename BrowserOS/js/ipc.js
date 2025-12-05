/**
 * Inter-Process Communication Manager
 * Implements pipes, message queues, shared memory, and signals
 */

class IPCManager {
    constructor(kernel) {
        this.kernel = kernel;

        // Pipes
        this.pipes = new Map();
        this.nextPipeId = 1;

        // Message queues
        this.messageQueues = new Map();
        this.nextMqId = 1;

        // Shared memory segments
        this.sharedMemory = new Map();
        this.nextShmId = 1;

        // Signal handlers
        this.signalHandlers = new Map();

        // Event subscriptions
        this.eventSubscriptions = new Map();
    }

    // ==================== Pipes ====================

    /**
     * Create a new pipe
     */
    createPipe() {
        const pipeId = this.nextPipeId++;

        const pipe = {
            id: pipeId,
            buffer: [],
            maxSize: 65536, // 64KB buffer
            readers: new Set(),
            writers: new Set(),
            closed: { read: false, write: false }
        };

        this.pipes.set(pipeId, pipe);

        // Return read and write file descriptors
        return {
            readFd: { type: 'pipe', id: pipeId, mode: 'read' },
            writeFd: { type: 'pipe', id: pipeId, mode: 'write' }
        };
    }

    /**
     * Write to pipe
     */
    writePipe(pipeId, data) {
        const pipe = this.pipes.get(pipeId);

        if (!pipe) {
            return { error: 'EBADF' };
        }

        if (pipe.closed.write) {
            return { error: 'EPIPE' };
        }

        if (pipe.closed.read && pipe.readers.size === 0) {
            // SIGPIPE would be sent here
            return { error: 'EPIPE' };
        }

        // Check buffer space
        const currentSize = pipe.buffer.reduce((sum, chunk) => sum + chunk.length, 0);

        if (currentSize + data.length > pipe.maxSize) {
            return { error: 'EAGAIN', written: 0 };
        }

        pipe.buffer.push(data);

        // Wake up any blocked readers
        this.wakeupPipeReaders(pipeId);

        return { written: data.length };
    }

    /**
     * Read from pipe
     */
    readPipe(pipeId, size) {
        const pipe = this.pipes.get(pipeId);

        if (!pipe) {
            return { error: 'EBADF' };
        }

        if (pipe.buffer.length === 0) {
            if (pipe.closed.write && pipe.writers.size === 0) {
                return { data: '', eof: true };
            }
            return { error: 'EAGAIN', data: '' };
        }

        // Read from buffer
        let result = '';
        let remaining = size;

        while (remaining > 0 && pipe.buffer.length > 0) {
            const chunk = pipe.buffer[0];

            if (chunk.length <= remaining) {
                result += chunk;
                remaining -= chunk.length;
                pipe.buffer.shift();
            } else {
                result += chunk.slice(0, remaining);
                pipe.buffer[0] = chunk.slice(remaining);
                remaining = 0;
            }
        }

        return { data: result, bytesRead: result.length };
    }

    /**
     * Close pipe end
     */
    closePipe(pipeId, mode) {
        const pipe = this.pipes.get(pipeId);

        if (!pipe) {
            return { error: 'EBADF' };
        }

        if (mode === 'read') {
            pipe.closed.read = true;
        } else {
            pipe.closed.write = true;
        }

        // Delete pipe if both ends closed
        if (pipe.closed.read && pipe.closed.write) {
            this.pipes.delete(pipeId);
        }

        return { success: true };
    }

    wakeupPipeReaders(pipeId) {
        // Wake up processes blocked on pipe read
        for (const [pid, event] of this.kernel.scheduler.waitingQueue) {
            if (event.type === 'pipe_read' && event.pipeId === pipeId) {
                this.kernel.scheduler.unblockProcess(pid);
            }
        }
    }

    // ==================== Message Queues ====================

    /**
     * Create or get message queue
     */
    createMessageQueue(key) {
        // Check if queue with this key exists
        for (const [id, queue] of this.messageQueues) {
            if (queue.key === key) {
                return { mqid: id };
            }
        }

        const mqid = this.nextMqId++;

        this.messageQueues.set(mqid, {
            id: mqid,
            key: key,
            messages: [],
            maxMessages: 1000,
            maxSize: 1024 * 1024, // 1MB
            currentSize: 0,
            permissions: 0o644,
            created: Date.now()
        });

        return { mqid };
    }

    /**
     * Send message to queue
     */
    sendMessage(mqid, message, msgtype = 1) {
        const queue = this.messageQueues.get(mqid);

        if (!queue) {
            return { error: 'EIDRM' };
        }

        const msgSize = JSON.stringify(message).length;

        if (queue.messages.length >= queue.maxMessages) {
            return { error: 'EAGAIN' };
        }

        if (queue.currentSize + msgSize > queue.maxSize) {
            return { error: 'EAGAIN' };
        }

        queue.messages.push({
            type: msgtype,
            data: message,
            size: msgSize,
            timestamp: Date.now()
        });

        queue.currentSize += msgSize;

        // Wake up waiting receivers
        this.wakeupMessageReceivers(mqid, msgtype);

        return { success: true };
    }

    /**
     * Receive message from queue
     */
    receiveMessage(mqid, msgtype = 0) {
        const queue = this.messageQueues.get(mqid);

        if (!queue) {
            return { error: 'EIDRM' };
        }

        // Find matching message
        let index = -1;

        if (msgtype === 0) {
            // First message of any type
            index = 0;
        } else if (msgtype > 0) {
            // First message of specific type
            index = queue.messages.findIndex(m => m.type === msgtype);
        } else {
            // First message with type <= |msgtype|
            const maxType = Math.abs(msgtype);
            index = queue.messages.findIndex(m => m.type <= maxType);
        }

        if (index === -1) {
            return { error: 'ENOMSG' };
        }

        const message = queue.messages.splice(index, 1)[0];
        queue.currentSize -= message.size;

        return { message: message.data, type: message.type };
    }

    wakeupMessageReceivers(mqid, msgtype) {
        // Wake up processes blocked on this message queue
        for (const [pid, event] of this.kernel.scheduler.waitingQueue) {
            if (event.type === 'msgrcv' && event.mqid === mqid) {
                // Check if msgtype matches
                if (event.msgtype === 0 || event.msgtype === msgtype) {
                    this.kernel.scheduler.unblockProcess(pid);
                }
            }
        }
    }

    // ==================== Shared Memory ====================

    createSharedMemory(key, size, flags) {
        // Check if segment with this key exists
        for (const [id, segment] of this.sharedMemory) {
            if (segment.key === key) {
                return { shmid: id };
            }
        }

        const shmid = this.nextShmId++;

        this.sharedMemory.set(shmid, {
            id: shmid,
            key: key,
            size: size,
            buffer: new ArrayBuffer(size),
            permissions: flags & 0x1ff,
            creator: this.kernel.scheduler.getCurrentPid(),
            attached: new Set(),
            created: Date.now()
        });

        return { shmid };
    }

    attachSharedMemory(shmid, addr, flags) {
        const segment = this.sharedMemory.get(shmid);

        if (!segment) {
            return { error: 'EINVAL' };
        }

        const process = this.kernel.processTable.get(this.kernel.scheduler.getCurrentPid());

        // In a real OS, this would map the memory into the process's address space.
        // Here, we'll just give a reference to the buffer.
        segment.attached.add(process.pid);

        return { addr: segment.buffer };
    }

    detachSharedMemory(addr) {
        // In this simulation, detaching is harder since we can't unmap easily.
        // We'll find the segment by the buffer reference.
        for (const [id, segment] of this.sharedMemory) {
            if (segment.buffer === addr) {
                const pid = this.kernel.scheduler.getCurrentPid();
                segment.attached.delete(pid);

                // If last process detaches and segment is marked for deletion, delete it.
                if (segment.attached.size === 0 && segment.markedForDeletion) {
                    this.sharedMemory.delete(id);
                }

                return { success: true };
            }
        }

        return { error: 'EINVAL' };
    }

    // ==================== Signals ====================

    sendSignal(pid, signal) {
        const process = this.kernel.processTable.get(pid);
        if (!process) {
            return { error: 'ESRCH' };
        }

        // Get signal handler for this process
        const handler = this.signalHandlers.get(pid)?.get(signal);

        if (handler) {
            // Custom handler
            handler();
        } else {
            // Default action
            this.defaultSignalAction(pid, signal);
        }

        return { success: true };
    }

    registerSignalHandler(pid, signal, handler) {
        if (!this.signalHandlers.has(pid)) {
            this.signalHandlers.set(pid, new Map());
        }
        this.signalHandlers.get(pid).set(signal, handler);
    }

    defaultSignalAction(pid, signal) {
        switch (signal) {
            case 'SIGTERM':
            case 'SIGKILL':
            case 'SIGINT':
                this.kernel.syscall(0x03, { pid, exitCode: 128 + 9 });
                break;
            case 'SIGSTOP':
                this.kernel.scheduler.suspendProcess(pid);
                break;
            case 'SIGCONT':
                this.kernel.scheduler.resumeProcess(pid);
                break;
            // Other signals might be ignored by default
        }
    }

    // ==================== Generic IPC ====================
    // Simplified message passing between processes by PID

    send(pid, message) {
        const process = this.kernel.processTable.get(pid);
        if (!process) {
            return { error: 'ESRCH' };
        }

        this.kernel.emit('ipc:message', {
            to: pid,
            from: this.kernel.scheduler.getCurrentPid(),
            data: message
        });

        return { success: true };
    }
}