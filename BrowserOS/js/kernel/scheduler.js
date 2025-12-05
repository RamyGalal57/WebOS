/**
 * Scheduler algorithms
 */
const SchedulerAlgorithm = {
    ROUND_ROBIN: 'round_robin',
    PRIORITY: 'priority',
    MULTILEVEL_FEEDBACK: 'multilevel_feedback',
    CFS: 'completely_fair'
};

/**
 * Process Scheduler
 */
class Scheduler {
    constructor(kernel, quantum = 50) {
        this.kernel = kernel;
        this.quantum = quantum;
        this.algorithm = SchedulerAlgorithm.MULTILEVEL_FEEDBACK;
        this.running = false;
        this.timer = null;

        // Ready queues (multilevel)
        this.queues = [
            [], // Priority 0 (highest) - Interactive
            [], // Priority 1 - Normal
            [], // Priority 2 - Batch
            []  // Priority 3 (lowest) - Idle
        ];

        // CFS-like virtual runtime tracking
        this.vruntime = new Map();

        // Statistics
        this.stats = {
            contextSwitches: 0,
            totalCPUTime: 0,
            idleTime: 0
        };

        // Current quantum timeslices for each queue
        this.quantumMultipliers = [1, 2, 4, 8];
    }

    async initialize() {
        this.kernel.log('Scheduler', `Initialized with ${this.quantum}ms quantum`);
        this.start();
    }

    /**
     * Start scheduler
     */
    start() {
        if (this.running) return;

        this.running = true;
        this._scheduleNext();
        this.kernel.log('Scheduler', 'Started');
    }

    /**
     * Stop scheduler
     */
    stop() {
        this.running = false;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.kernel.log('Scheduler', 'Stopped');
    }

    /**
     * Add process to ready queue
     */
    addProcess(pid, priority = 1) {
        const pcb = this.kernel.processManager.getProcess(pid);
        if (!pcb) return;

        // Normalize priority to queue index
        const queueIndex = Math.min(Math.max(0, priority), this.queues.length - 1);

        // Avoid duplicates
        if (!this.queues[queueIndex].includes(pid)) {
            this.queues[queueIndex].push(pid);
        }

        // Initialize virtual runtime for CFS
        if (!this.vruntime.has(pid)) {
            this.vruntime.set(pid, 0);
        }

        pcb.state = ProcessState.READY;
    }

    /**
     * Remove process from all queues
     */
    removeProcess(pid) {
        for (const queue of this.queues) {
            const index = queue.indexOf(pid);
            if (index > -1) {
                queue.splice(index, 1);
            }
        }
        this.vruntime.delete(pid);
    }

    /**
     * Schedule next process
     */
    _scheduleNext() {
        if (!this.running) return;

        const currentPid = this.kernel.processManager.getCurrentPid();

        // Save context of current process
        if (currentPid) {
            const currentPcb = this.kernel.processManager.getProcess(currentPid);
            if (currentPcb && currentPcb.state === ProcessState.RUNNING) {
                currentPcb.state = ProcessState.READY;
                this._requeueProcess(currentPid);
            }
        }

        // Select next process based on algorithm
        const nextPid = this._selectNextProcess();

        if (nextPid !== null) {
            this._contextSwitch(nextPid);
        } else {
            // Idle - no processes to run
            this.stats.idleTime += this.quantum;
        }

        // Schedule next tick
        const currentQueue = this._getProcessQueue(nextPid);
        const actualQuantum = this.quantum * (this.quantumMultipliers[currentQueue] || 1);

        this.timer = setTimeout(() => this._scheduleNext(), actualQuantum);
    }

    /**
     * Select next process based on scheduling algorithm
     */
    _selectNextProcess() {
        switch (this.algorithm) {
            case SchedulerAlgorithm.ROUND_ROBIN:
                return this._selectRoundRobin();
            case SchedulerAlgorithm.PRIORITY:
                return this._selectPriority();
            case SchedulerAlgorithm.MULTILEVEL_FEEDBACK:
                return this._selectMultilevelFeedback();
            case SchedulerAlgorithm.CFS:
                return this._selectCFS();
            default:
                return this._selectRoundRobin();
        }
    }

    /**
     * Round Robin selection
     */
    _selectRoundRobin() {
        for (const queue of this.queues) {
            if (queue.length > 0) {
                return queue.shift();
            }
        }
        return null;
    }

    /**
     * Priority-based selection
     */
    _selectPriority() {
        // Always pick from highest priority non-empty queue
        for (const queue of this.queues) {
            if (queue.length > 0) {
                // Sort by priority within queue
                const processes = queue.map(pid => ({
                    pid,
                    pcb: this.kernel.processManager.getProcess(pid)
                })).filter(p => p.pcb);

                processes.sort((a, b) => a.pcb.priority - b.pcb.priority);

                if (processes.length > 0) {
                    const selected = processes[0].pid;
                    const index = queue.indexOf(selected);
                    queue.splice(index, 1);
                    return selected;
                }
            }
        }
        return null;
    }

    /**
     * Multilevel Feedback Queue selection
     */
    _selectMultilevelFeedback() {
        for (let i = 0; i < this.queues.length; i++) {
            if (this.queues[i].length > 0) {
                const pid = this.queues[i].shift();
                return pid;
            }
        }
        return null;
    }

    /**
     * Completely Fair Scheduler selection
     */
    _selectCFS() {
        let minVruntime = Infinity;
        let selectedPid = null;

        for (const queue of this.queues) {
            for (const pid of queue) {
                const vrt = this.vruntime.get(pid) || 0;
                if (vrt < minVruntime) {
                    minVruntime = vrt;
                    selectedPid = pid;
                }
            }
        }

        if (selectedPid !== null) {
            // Remove from queue
            for (const queue of this.queues) {
                const index = queue.indexOf(selectedPid);
                if (index > -1) {
                    queue.splice(index, 1);
                    break;
                }
            }
        }

        return selectedPid;
    }

    /**
     * Context switch to new process
     */
    _contextSwitch(newPid) {
        const oldPid = this.kernel.processManager.getCurrentPid();

        // Save old context
        if (oldPid) {
            const oldPcb = this.kernel.processManager.getProcess(oldPid);
            if (oldPcb) {
                oldPcb.savedContext = oldPcb.saveContext();
            }
        }

        // Switch to new process
        this.kernel.processManager.setCurrentProcess(newPid);

        const newPcb = this.kernel.processManager.getProcess(newPid);
        if (newPcb) {
            newPcb.state = ProcessState.RUNNING;

            // Update virtual runtime (CFS)
            const currentVrt = this.vruntime.get(newPid) || 0;
            this.vruntime.set(newPid, currentVrt + this.quantum);

            // Update CPU time
            newPcb.cpuTime += this.quantum;

            // Restore context
            if (newPcb.savedContext) {
                newPcb.restoreContext(newPcb.savedContext);
            }
        }

        this.stats.contextSwitches++;
        this.stats.totalCPUTime += this.quantum;

        this.kernel._emit('contextSwitch', { from: oldPid, to: newPid });
    }

    /**
     * Requeue process after running
     */
    _requeueProcess(pid) {
        const currentQueue = this._getProcessQueue(pid);

        if (this.algorithm === SchedulerAlgorithm.MULTILEVEL_FEEDBACK) {
            // Move to lower priority queue if used full quantum
            const newQueue = Math.min(currentQueue + 1, this.queues.length - 1);
            this.queues[newQueue].push(pid);
        } else {
            // Just add back to same queue
            if (!this.queues[currentQueue].includes(pid)) {
                this.queues[currentQueue].push(pid);
            }
        }
    }

    /**
     * Get queue index for process
     */
    _getProcessQueue(pid) {
        for (let i = 0; i < this.queues.length; i++) {
            if (this.queues[i].includes(pid)) {
                return i;
            }
        }
        return 1; // Default to normal queue
    }

    /**
     * Boost all processes to highest priority (aging prevention)
     */
    boostPriorities() {
        for (let i = 1; i < this.queues.length; i++) {
            while (this.queues[i].length > 0) {
                this.queues[0].push(this.queues[i].shift());
            }
        }
        this.kernel.log('Scheduler', 'Priority boost completed');
    }

    /**
     * Block process (waiting for I/O)
     */
    blockProcess(pid) {
        this.removeProcess(pid);
        const pcb = this.kernel.processManager.getProcess(pid);
        if (pcb) {
            pcb.state = ProcessState.BLOCKED;
        }
    }

    /**
     * Unblock process (I/O completed)
     */
    unblockProcess(pid) {
        const pcb = this.kernel.processManager.getProcess(pid);
        if (pcb && pcb.state === ProcessState.BLOCKED) {
            // Add to high priority queue (I/O bound processes)
            this.addProcess(pid, 0);
        }
    }

    /**
     * Set scheduling algorithm
     */
    setAlgorithm(algorithm) {
        if (Object.values(SchedulerAlgorithm).includes(algorithm)) {
            this.algorithm = algorithm;
            this.kernel.log('Scheduler', `Algorithm changed to ${algorithm}`);
        }
    }

    /**
     * Get scheduler statistics
     */
    getStats() {
        return {
            ...this.stats,
            algorithm: this.algorithm,
            quantum: this.quantum,
            queueLengths: this.queues.map(q => q.length),
            running: this.running
        };
    }
}
