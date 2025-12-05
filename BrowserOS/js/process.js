/**
 * Process Scheduler
 * Implements preemptive round-robin scheduling with priority queues
 */

class ProcessScheduler {
    constructor(kernel) {
        this.kernel = kernel;

        // Scheduler configuration
        this.quantum = 50; // Time slice in ms
        this.maxPriority = 20;
        this.minPriority = -20;

        // Priority queues (higher priority = lower number)
        this.readyQueues = new Map();
        for (let p = this.minPriority; p <= this.maxPriority; p++) {
            this.readyQueues.set(p, []);
        }

        // Current process
        this.currentPid = null;
        this.currentStartTime = null;

        // Process states
        this.waitingQueue = new Map(); // Processes waiting for I/O or events
        this.sleepingQueue = new Map(); // Processes sleeping for a duration

        // Statistics
        this.stats = {
            contextSwitches: 0,
            totalRunTime: 0,
            idleTime: 0,
            cpuUsage: 0
        };

        // CPU usage tracking
        this.usageHistory = [];
        this.maxHistoryLength = 100;

        // PID generation
        this.nextPid = 100;
    }

    /**
     * Set time quantum
     */
    setQuantum(ms) {
        this.quantum = ms;
    }

    /**
     * Generate unique PID
     */
    generatePid() {
        return this.nextPid++;
    }

    /**
     * Add process to scheduler
     */
    addProcess(process) {
        const priority = process.priority || 0;
        const clampedPriority = Math.max(this.minPriority, Math.min(this.maxPriority, priority));

        process.schedulerState = {
            priority: clampedPriority,
            basePriority: clampedPriority,
            runTime: 0,
            waitTime: 0,
            lastScheduled: null,
            state: 'ready'
        };

        this.readyQueues.get(clampedPriority).push(process.pid);

        return true;
    }

    /**
     * Remove process from scheduler
     */
    removeProcess(pid) {
        // Remove from ready queues
        for (const [priority, queue] of this.readyQueues) {
            const index = queue.indexOf(pid);
            if (index !== -1) {
                queue.splice(index, 1);
                return true;
            }
        }

        // Remove from waiting queue
        this.waitingQueue.delete(pid);

        // Remove from sleeping queue
        this.sleepingQueue.delete(pid);

        // If it's the current process, trigger reschedule
        if (this.currentPid === pid) {
            this.currentPid = null;
        }

        return true;
    }

    /**
     * Suspend a process
     */
    suspendProcess(pid) {
        this.removeFromReadyQueues(pid);

        const process = this.kernel.processTable.get(pid);
        if (process) {
            process.schedulerState.state = 'suspended';
        }

        if (this.currentPid === pid) {
            this.schedule();
        }
    }

    /**
     * Resume a suspended process
     */
    resumeProcess(pid) {
        const process = this.kernel.processTable.get(pid);
        if (process && process.schedulerState.state === 'suspended') {
            process.schedulerState.state = 'ready';
            const priority = process.schedulerState.priority;
            this.readyQueues.get(priority).push(pid);
        }
    }

    /**
     * Remove process from all ready queues
     */
    removeFromReadyQueues(pid) {
        for (const [priority, queue] of this.readyQueues) {
            const index = queue.indexOf(pid);
            if (index !== -1) {
                queue.splice(index, 1);
                return true;
            }
        }
        return false;
    }

    /**
     * Block process waiting for an event
     */
    blockProcess(pid, event) {
        this.removeFromReadyQueues(pid);

        const process = this.kernel.processTable.get(pid);
        if (process) {
            process.schedulerState.state = 'blocked';
            process.schedulerState.waitingFor = event;
            this.waitingQueue.set(pid, event);
        }

        if (this.currentPid === pid) {
            this.schedule();
        }
    }

    /**
     * Unblock a process
     */
    unblockProcess(pid) {
        const event = this.waitingQueue.get(pid);
        if (event) {
            this.waitingQueue.delete(pid);

            const process = this.kernel.processTable.get(pid);
            if (process) {
                process.schedulerState.state = 'ready';
                const priority = process.schedulerState.priority;

                // Boost priority slightly for I/O-bound processes
                const boostedPriority = Math.max(this.minPriority, priority - 2);
                this.readyQueues.get(boostedPriority).push(pid);
            }
        }
    }

    /**
     * Put process to sleep for a duration
     */
    sleepProcess(pid, duration) {
        this.removeFromReadyQueues(pid);

        const process = this.kernel.processTable.get(pid);
        if (process) {
            process.schedulerState.state = 'sleeping';
            this.sleepingQueue.set(pid, {
                wakeTime: Date.now() + duration
            });
        }

        if (this.currentPid === pid) {
            this.schedule();
        }
    }

    /**
     * Wake up sleeping processes
     */
    wakeupSleepingProcesses() {
        const now = Date.now();

        for (const [pid, sleepInfo] of this.sleepingQueue) {
            if (now >= sleepInfo.wakeTime) {
                this.sleepingQueue.delete(pid);

                const process = this.kernel.processTable.get(pid);
                if (process) {
                    process.schedulerState.state = 'ready';
                    const priority = process.schedulerState.priority;
                    this.readyQueues.get(priority).push(pid);
                }
            }
        }
    }

    /**
     * Main scheduling function
     * Selects next process to run using priority-based round-robin
     */
    schedule() {
        // Check sleeping processes first
        this.wakeupSleepingProcesses();

        // Save current process state if exists
        if (this.currentPid !== null) {
            const currentProcess = this.kernel.processTable.get(this.currentPid);

            if (currentProcess && currentProcess.schedulerState.state === 'running') {
                // Calculate run time
                const runTime = Date.now() - this.currentStartTime;
                currentProcess.schedulerState.runTime += runTime;

                // Age the priority (lower priority for CPU-bound)
                this.agePriority(this.currentPid, runTime);

                // Return to ready queue
                currentProcess.schedulerState.state = 'ready';
                const priority = currentProcess.schedulerState.priority;
                this.readyQueues.get(priority).push(this.currentPid);
            }
        }

        // Select next process from highest priority non-empty queue
        for (let p = this.minPriority; p <= this.maxPriority; p++) {
            const queue = this.readyQueues.get(p);

            if (queue.length > 0) {
                const nextPid = queue.shift();
                const process = this.kernel.processTable.get(nextPid);

                if (process) {
                    this.currentPid = nextPid;
                    this.currentStartTime = Date.now();
                    process.schedulerState.state = 'running';
                    process.schedulerState.lastScheduled = Date.now();
                    this.stats.contextSwitches++;

                    return nextPid;
                }
            }
        }

        // No process ready, idle
        this.currentPid = null;
        return null;
    }

    /**
     * Age process priority based on behavior
     */
    agePriority(pid, runTime) {
        const process = this.kernel.processTable.get(pid);
        if (!process) return;

        const state = process.schedulerState;

        // If process used full quantum, it's CPU-bound, lower priority
        if (runTime >= this.quantum * 0.9) {
            state.priority = Math.min(this.maxPriority, state.priority + 1);
        }

        // Gradually restore to base priority
        if (state.priority > state.basePriority) {
            state.priority = Math.max(state.basePriority, state.priority - 0.1);
        }
    }

    /**
     * Timer tick - called regularly by kernel
     */
    tick(deltaTime) {
        // Update CPU usage statistics
        this.updateCpuUsage(deltaTime);

        // Check if current process has exceeded quantum
        if (this.currentPid !== null) {
            const elapsed = Date.now() - this.currentStartTime;

            if (elapsed >= this.quantum) {
                this.schedule();
            }
        } else {
            // Idle, try to schedule
            this.schedule();
        }
    }

    /**
     * Update CPU usage statistics
     */
    updateCpuUsage(deltaTime) {
        const isBusy = this.currentPid !== null;

        this.usageHistory.push({
            timestamp: Date.now(),
            busy: isBusy,
            duration: deltaTime
        });

        // Trim history
        while (this.usageHistory.length > this.maxHistoryLength) {
            this.usageHistory.shift();
        }

        // Calculate CPU usage over history window
        let busyTime = 0;
        let totalTime = 0;

        for (const sample of this.usageHistory) {
            if (sample.busy) busyTime += sample.duration;
            totalTime += sample.duration;
        }

        this.stats.cpuUsage = totalTime > 0 ? (busyTime / totalTime) * 100 : 0;
    }

    /**
     * Set process priority
     */
    setPriority(pid, priority) {
        const clampedPriority = Math.max(this.minPriority, Math.min(this.maxPriority, priority));

        const process = this.kernel.processTable.get(pid);
        if (!process) return false;

        const oldPriority = process.schedulerState.priority;

        // Remove from old queue
        const oldQueue = this.readyQueues.get(oldPriority);
        const index = oldQueue.indexOf(pid);
        if (index !== -1) {
            oldQueue.splice(index, 1);
        }

        // Update priority
        process.schedulerState.priority = clampedPriority;
        process.schedulerState.basePriority = clampedPriority;

        // Add to new queue if ready
        if (process.schedulerState.state === 'ready') {
            this.readyQueues.get(clampedPriority).push(pid);
        }

        return true;
    }

    /**
     * Get current process ID
     */
    getCurrentPid() {
        return this.currentPid;
    }

    /**
     * Get CPU usage percentage
     */
    getCpuUsage() {
        return this.stats.cpuUsage;
    }

    /**
     * Get scheduler statistics
     */
    getStats() {
        let readyCount = 0;
        for (const queue of this.readyQueues.values()) {
            readyCount += queue.length;
        }

        return {
            ...this.stats,
            readyProcesses: readyCount,
            waitingProcesses: this.waitingQueue.size,
            sleepingProcesses: this.sleepingQueue.size,
            currentPid: this.currentPid,
            quantum: this.quantum
        };
    }

    /**
     * Get process list with scheduler info
     */
    getProcessList() {
        const list = [];

        for (const [pid, process] of this.kernel.processTable) {
            list.push({
                pid: pid,
                name: process.name,
                state: process.schedulerState?.state || 'unknown',
                priority: process.schedulerState?.priority || 0,
                runTime: process.schedulerState?.runTime || 0,
                created: process.created
            });
        }

        return list.sort((a, b) => a.pid - b.pid);
    }
}