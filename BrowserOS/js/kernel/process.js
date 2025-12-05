/**
 * Process States
 */
const ProcessState = {
    NEW: 'NEW',
    READY: 'READY',
    RUNNING: 'RUNNING',
    WAITING: 'WAITING',
    BLOCKED: 'BLOCKED',
    TERMINATED: 'TERMINATED',
    ZOMBIE: 'ZOMBIE'
};

/**
 * Process Control Block (PCB)
 */
class ProcessControlBlock {
    constructor(pid, name, parentPid = null) {
        this.pid = pid;
        this.name = name;
        this.parentPid = parentPid;
        this.state = ProcessState.NEW;
        this.priority = 0;
        this.createdAt = Date.now();
        this.cpuTime = 0;
        this.memoryUsage = 0;

        // Execution context
        this.context = {
            programCounter: 0,
            registers: new Map(),
            stack: [],
            heap: null
        };

        // File descriptors
        this.fileDescriptors = new Map([
            [0, { type: 'stdin', stream: null }],
            [1, { type: 'stdout', stream: null }],
            [2, { type: 'stderr', stream: null }]
        ]);

        // Signal handlers
        this.signalHandlers = new Map();
        this.pendingSignals = [];

        // Environment
        this.environment = new Map([
            ['PATH', '/system/bin:/home/user/bin'],
            ['HOME', '/home/user'],
            ['USER', 'user'],
            ['PWD', '/home/user']
        ]);

        // UI binding (for graphical processes)
        this.window = null;
        this.canvas = null;
    }

    /**
     * Save current execution context
     */
    saveContext() {
        return {
            programCounter: this.context.programCounter,
            registers: new Map(this.context.registers),
            stackPointer: this.context.stack.length
        };
    }

    /**
     * Restore execution context
     */
    restoreContext(savedContext) {
        this.context.programCounter = savedContext.programCounter;
        this.context.registers = new Map(savedContext.registers);
    }
}

/**
 * Process Manager - Handles process lifecycle
 */
class ProcessManager {
    constructor(kernel, maxProcesses) {
        this.kernel = kernel;
        this.maxProcesses = maxProcesses;
        this.processes = new Map();
        this.pidCounter = 0;
        this.currentPid = null;
        this.processTree = new Map(); // parent -> children mapping
    }

    async initialize() {
        // Create init process (PID 1)
        await this.createProcess('init', null, {
            priority: -20, // Highest priority
            isSystemProcess: true
        });

        this.kernel.log('ProcessManager', `Initialized with max ${this.maxProcesses} processes`);
    }

    /**
     * Create a new process
     */
    async createProcess(name, parentPid = null, options = {}) {
        if (this.processes.size >= this.maxProcesses) {
            throw new Error('Maximum process limit reached');
        }

        const pid = ++this.pidCounter;
        const pcb = new ProcessControlBlock(pid, name, parentPid);

        // Apply options
        if (options.priority !== undefined) pcb.priority = options.priority;
        if (options.environment) {
            for (const [key, value] of Object.entries(options.environment)) {
                pcb.environment.set(key, value);
            }
        }

        // Allocate memory for process
        const memoryBlock = await this.kernel.memoryManager.allocate(64 * 1024); // 64KB default
        pcb.context.heap = memoryBlock;
        pcb.memoryUsage = 64 * 1024;

        // Register in process table
        this.processes.set(pid, pcb);

        // Update process tree
        if (parentPid) {
            if (!this.processTree.has(parentPid)) {
                this.processTree.set(parentPid, []);
            }
            this.processTree.get(parentPid).push(pid);
        }

        // Set state to ready
        pcb.state = ProcessState.READY;

        this.kernel.log('ProcessManager', `Created process ${name} (PID: ${pid})`);
        this.kernel._emit('processCreated', { pid, name });

        return pid;
    }

    /**
     * Fork a process (create child copy)
     */
    async fork(parentPid) {
        const parent = this.processes.get(parentPid);
        if (!parent) {
            throw new Error(`Process ${parentPid} not found`);
        }

        const childPid = await this.createProcess(
            `${parent.name}_child`,
            parentPid,
            { priority: parent.priority }
        );

        const child = this.processes.get(childPid);

        // Copy parent's environment
        child.environment = new Map(parent.environment);

        // Copy parent's context (simplified)
        child.context.programCounter = parent.context.programCounter;
        child.context.registers = new Map(parent.context.registers);

        return childPid;
    }

    /**
     * Execute a program in a process
     */
    async exec(programPath, args = [], options = {}) {
        const pid = await this.createProcess(programPath.split('/').pop(), this.currentPid, options);
        const pcb = this.processes.get(pid);

        // Load program (in browser context, this loads a JS module)
        try {
            const program = await this._loadProgram(programPath);

            // Execute program in isolated context
            this._executeProgram(pcb, program, args);

            return pid;
        } catch (error) {
            await this.terminate(pid, 1);
            throw error;
        }
    }

    /**
     * Load program from filesystem
     */
    async _loadProgram(path) {
        const content = await this.kernel.fileSystem.readFile(path);

        // For JavaScript programs
        if (path.endsWith('.js')) {
            return new Function('process', 'kernel', 'args', content);
        }

        // For built-in apps
        if (path.startsWith('/system/apps/')) {
            const appName = path.split('/').pop().replace('.app', '');
            return window.BrowserOS.apps[appName];
        }

        throw new Error(`Unknown program format: ${path}`);
    }

    /**
     * Execute program in process context
     */
    _executeProgram(pcb, program, args) {
        pcb.state = ProcessState.RUNNING;

        const processAPI = this._createProcessAPI(pcb);

        // Run in next tick to allow async execution
        setTimeout(async () => {
            try {
                await program(processAPI, this.kernel, args);
            } catch (error) {
                this.kernel.log('ProcessManager', `Process ${pcb.pid} error: ${error.message}`);
                await this.terminate(pcb.pid, 1);
            }
        }, 0);
    }

    /**
     * Create API object for process
     */
    _createProcessAPI(pcb) {
        return {
            pid: pcb.pid,
            name: pcb.name,
            env: Object.fromEntries(pcb.environment),

            exit: (code = 0) => this.terminate(pcb.pid, code),

            stdout: {
                write: (data) => this._writeOutput(pcb, 1, data)
            },
            stderr: {
                write: (data) => this._writeOutput(pcb, 2, data)
            },
            stdin: {
                read: () => this._readInput(pcb)
            },

            getenv: (key) => pcb.environment.get(key),
            setenv: (key, value) => pcb.environment.set(key, value),

            cwd: () => pcb.environment.get('PWD'),
            chdir: (path) => pcb.environment.set('PWD', path),

            // Signal handling
            on: (signal, handler) => pcb.signalHandlers.set(signal, handler),

            // Memory operations
            malloc: (size) => this.kernel.memoryManager.allocateForProcess(pcb.pid, size),
            free: (addr) => this.kernel.memoryManager.freeForProcess(pcb.pid, addr)
        };
    }

    /**
     * Write to process output stream
     */
    _writeOutput(pcb, fd, data) {
        // If process has a terminal, write to it
        if (pcb.window && pcb.window.terminal) {
            pcb.window.terminal.write(data);
        }

        // Emit output event
        this.kernel._emit('processOutput', { pid: pcb.pid, fd, data });
    }

    /**
     * Terminate a process
     */
    async terminate(pid, exitCode = 0) {
        const pcb = this.processes.get(pid);
        if (!pcb) return;

        this.kernel.log('ProcessManager', `Terminating process ${pid} with code ${exitCode}`);

        pcb.state = ProcessState.TERMINATED;
        pcb.exitCode = exitCode;

        // Close all file descriptors
        for (const [fd, descriptor] of pcb.fileDescriptors) {
            if (descriptor.stream) {
                await this.kernel.fileSystem.close(fd);
            }
        }

        // Free process memory
        if (pcb.context.heap) {
            await this.kernel.memoryManager.free(pcb.context.heap);
        }

        // Close associated window
        if (pcb.window) {
            this.kernel.windowManager.closeWindow(pcb.window.id);
        }

        // Handle child processes (reparent to init)
        const children = this.processTree.get(pid) || [];
        for (const childPid of children) {
            const child = this.processes.get(childPid);
            if (child) {
                child.parentPid = 1; // Reparent to init
            }
        }
        this.processTree.delete(pid);

        // Notify parent
        if (pcb.parentPid) {
            const parent = this.processes.get(pcb.parentPid);
            if (parent && parent.signalHandlers.has('SIGCHLD')) {
                parent.signalHandlers.get('SIGCHLD')({ pid, exitCode });
            }
        }

        // Remove from process table
        this.processes.delete(pid);

        this.kernel._emit('processTerminated', { pid, exitCode });
    }

    /**
     * Send signal to process
     */
    async kill(pid, signal) {
        const pcb = this.processes.get(pid);
        if (!pcb) {
            throw new Error(`Process ${pid} not found`);
        }

        this.kernel.log('ProcessManager', `Sending signal ${signal} to process ${pid}`);

        switch (signal) {
            case 'SIGTERM':
            case 'SIGKILL':
                await this.terminate(pid, 128 + 15);
                break;
            case 'SIGSTOP':
                pcb.state = ProcessState.BLOCKED;
                break;
            case 'SIGCONT':
                if (pcb.state === ProcessState.BLOCKED) {
                    pcb.state = ProcessState.READY;
                }
                break;
            default:
                // Custom signal handling
                if (pcb.signalHandlers.has(signal)) {
                    pcb.signalHandlers.get(signal)();
                }
        }
    }

    /**
     * Get current process ID
     */
    getCurrentPid() {
        return this.currentPid;
    }

    /**
     * Set current process
     */
    setCurrentProcess(pid) {
        this.currentPid = pid;
        const pcb = this.processes.get(pid);
        if (pcb) {
            pcb.state = ProcessState.RUNNING;
        }
    }

    /**
     * Get process by PID
     */
    getProcess(pid) {
        return this.processes.get(pid);
    }

    /**
     * Get all processes
     */
    getAllProcesses() {
        return Array.from(this.processes.values());
    }

    /**
     * Get process statistics
     */
    getStats() {
        const processes = this.getAllProcesses();
        return {
            total: processes.length,
            running: processes.filter(p => p.state === ProcessState.RUNNING).length,
            ready: processes.filter(p => p.state === ProcessState.READY).length,
            blocked: processes.filter(p => p.state === ProcessState.BLOCKED).length,
            zombie: processes.filter(p => p.state === ProcessState.ZOMBIE).length
        };
    }
}
