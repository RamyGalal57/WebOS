/**
 * BrowserOS Kernel
 * Version: 2.0.0
 *
 * Core kernel implementing:
 * - Process management
 * - Memory management
 * - Inter-process communication
 * - System call interface
 * - Event handling
 * - Resource allocation
 */

class Kernel {
    constructor() {
        // Kernel state
        this.state = {
            initialized: false,
            runLevel: 0,
            uptime: 0,
            lastTick: Date.now()
        };

        // Core subsystems
        this.processTable = new Map();
        this.memoryManager = null;
        this.fileSystem = null;
        this.windowManager = null;
        this.scheduler = null;
        this.ipcManager = null;

        // System resources
        this.resources = {
            totalMemory: 1024 * 1024 * 512, // 512MB virtual memory
            usedMemory: 0,
            cpuUsage: 0,
            processCount: 0
        };

        // Interrupt vector table
        this.interruptVectors = new Map();

        // System call table
        this.syscallTable = new Map();

        // Event queue for async operations
        this.eventQueue = [];

        // Kernel log buffer
        this.logBuffer = [];
        this.maxLogSize = 1000;

        // Initialize boot sequence
        this.bootSequence();
    }

    /**
     * Boot sequence - initializes all kernel subsystems
     * Order is critical for proper dependency resolution
     */
    async bootSequence() {
        this.log('BOOT', 'Starting BrowserOS Kernel v2.0.0');
        this.log('BOOT', 'Initializing core subsystems...');

        try {
            // Stage 1: Memory Manager
            await this.initMemoryManager();
            this.state.runLevel = 1;
            this.log('BOOT', 'Memory manager initialized');

            // Stage 2: File System
            await this.initFileSystem();
            this.state.runLevel = 2;
            this.log('BOOT', 'File system mounted');

            // Stage 3: Process Scheduler
            await this.initScheduler();
            this.state.runLevel = 3;
            this.log('BOOT', 'Process scheduler started');

            // Stage 4: IPC Manager
            await this.initIPCManager();
            this.state.runLevel = 4;
            this.log('BOOT', 'IPC manager initialized');

            // Stage 5: Window Manager
            await this.initWindowManager();
            this.state.runLevel = 5;
            this.log('BOOT', 'Window manager started');

            // Stage 6: Register system calls
            this.registerSystemCalls();
            this.log('BOOT', 'System calls registered');

            // Stage 7: Initialize drivers
            await this.initDrivers();
            this.state.runLevel = 6;
            this.log('BOOT', 'Device drivers loaded');

            // Stage 8: Start system services
            await this.startSystemServices();
            this.state.runLevel = 7;
            this.log('BOOT', 'System services started');

            // Mark kernel as initialized
            this.state.initialized = true;
            this.state.runLevel = 8;

            // Start the main kernel loop
            this.startKernelLoop();

            this.log('BOOT', 'Kernel initialization complete');
            this.emit('kernel:ready');

        } catch (error) {
            this.panic(`Boot failure at runlevel ${this.state.runLevel}: ${error.message}`);
        }
    }

    /**
     * Memory Manager Initialization
     */
    async initMemoryManager() {
        this.memoryManager = new MemoryManager(this.resources.totalMemory);

        // Reserve kernel memory space
        this.memoryManager.allocate('kernel', 1024 * 1024 * 64); // 64MB for kernel

        return true;
    }

    /**
     * File System Initialization
     */
    async initFileSystem() {
        this.fileSystem = new VirtualFileSystem();
        await this.fileSystem.init();

        // Create base directory structure
        await this.fileSystem.mkdir('/');
        await this.fileSystem.mkdir('/bin');
        await this.fileSystem.mkdir('/etc');
        await this.fileSystem.mkdir('/home');
        await this.fileSystem.mkdir('/home/user');
        await this.fileSystem.mkdir('/tmp');
        await this.fileSystem.mkdir('/var');
        await this.fileSystem.mkdir('/var/log');
        await this.fileSystem.mkdir('/dev');
        await this.fileSystem.mkdir('/proc');
        await this.fileSystem.mkdir('/sys');

        // Create essential system files
        await this.fileSystem.writeFile('/etc/hostname', 'browseros');
        await this.fileSystem.writeFile('/etc/passwd', 'root:x:0:0:root:/root:/bin/sh\nuser:x:1000:1000:User:/home/user:/bin/sh');
        await this.fileSystem.writeFile('/etc/motd', 'Welcome to BrowserOS!\n');

        return true;
    }

    /**
     * Process Scheduler Initialization
     */
    async initScheduler() {
        this.scheduler = new ProcessScheduler(this);
        this.scheduler.setQuantum(50); // 50ms time slice
        return true;
    }

    /**
     * IPC Manager Initialization
     */
    async initIPCManager() {
        this.ipcManager = new IPCManager(this);
        return true;
    }

    /**
     * Window Manager Initialization
     */
    async initWindowManager() {
        this.windowManager = new WindowManager(this);
        await this.windowManager.init();
        return true;
    }

    /**
     * Register all system calls
     */
    registerSystemCalls() {
        // Process syscalls
        this.syscallTable.set(0x01, this.syscall_fork.bind(this));
        this.syscallTable.set(0x02, this.syscall_exec.bind(this));
        this.syscallTable.set(0x03, this.syscall_exit.bind(this));
        this.syscallTable.set(0x04, this.syscall_wait.bind(this));
        this.syscallTable.set(0x05, this.syscall_kill.bind(this));
        this.syscallTable.set(0x06, this.syscall_getpid.bind(this));
        this.syscallTable.set(0x07, this.syscall_getppid.bind(this));

        // File syscalls
        this.syscallTable.set(0x10, this.syscall_open.bind(this));
        this.syscallTable.set(0x11, this.syscall_close.bind(this));
        this.syscallTable.set(0x12, this.syscall_read.bind(this));
        this.syscallTable.set(0x13, this.syscall_write.bind(this));
        this.syscallTable.set(0x14, this.syscall_seek.bind(this));
        this.syscallTable.set(0x15, this.syscall_stat.bind(this));
        this.syscallTable.set(0x16, this.syscall_mkdir.bind(this));
        this.syscallTable.set(0x17, this.syscall_rmdir.bind(this));
        this.syscallTable.set(0x18, this.syscall_unlink.bind(this));
        this.syscallTable.set(0x19, this.syscall_readdir.bind(this));

        // Memory syscalls
        this.syscallTable.set(0x20, this.syscall_brk.bind(this));
        this.syscallTable.set(0x21, this.syscall_mmap.bind(this));
        this.syscallTable.set(0x22, this.syscall_munmap.bind(this));

        // IPC syscalls
        this.syscallTable.set(0x30, this.syscall_pipe.bind(this));
        this.syscallTable.set(0x31, this.syscall_msgget.bind(this));
        this.syscallTable.set(0x32, this.syscall_msgsnd.bind(this));
        this.syscallTable.set(0x33, this.syscall_msgrcv.bind(this));
        this.syscallTable.set(0x34, this.syscall_shmget.bind(this));
        this.syscallTable.set(0x35, this.syscall_shmat.bind(this));
        this.syscallTable.set(0x36, this.syscall_shmdt.bind(this));

        // Window syscalls
        this.syscallTable.set(0x40, this.syscall_createWindow.bind(this));
        this.syscallTable.set(0x41, this.syscall_destroyWindow.bind(this));
        this.syscallTable.set(0x42, this.syscall_updateWindow.bind(this));
    }

    /**
     * System call dispatcher
     * @param {number} syscallNum - System call number
     * @param {Object} args - Arguments for the syscall
     * @returns {any} Result of the syscall
     */
    syscall(syscallNum, args = {}) {
        const handler = this.syscallTable.get(syscallNum);

        if (!handler) {
            this.log('SYSCALL', `Invalid syscall number: 0x${syscallNum.toString(16)}`);
            return { error: 'ENOSYS', message: 'Function not implemented' };
        }

        try {
            return handler(args);
        } catch (error) {
            this.log('SYSCALL', `Syscall 0x${syscallNum.toString(16)} failed: ${error.message}`);
            return { error: 'EFAULT', message: error.message };
        }
    }

    // ==================== Process System Calls ====================

    syscall_fork(args) {
        const parentPid = args.pid || this.scheduler.getCurrentPid();
        const parent = this.processTable.get(parentPid);

        if (!parent) {
            return { error: 'ESRCH', pid: -1 };
        }

        const childPid = this.scheduler.generatePid();
        const child = {
            pid: childPid,
            ppid: parentPid,
            name: parent.name + '_child',
            state: 'ready',
            priority: parent.priority,
            memory: this.memoryManager.fork(parent.memory),
            fds: new Map(parent.fds),
            env: { ...parent.env },
            cwd: parent.cwd,
            created: Date.now()
        };

        this.processTable.set(childPid, child);
        this.scheduler.addProcess(child);
        this.resources.processCount++;

        return { pid: childPid };
    }

    syscall_exec(args) {
        const { pid, program, argv = [], envp = {} } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        // Load program
        const programCode = this.loadProgram(program);
        if (!programCode) {
            return { error: 'ENOENT' };
        }

        // Reset process state
        process.name = program;
        process.argv = argv;
        process.env = { ...process.env, ...envp };
        process.code = programCode;
        process.state = 'ready';

        return { success: true };
    }

    syscall_exit(args) {
        const { pid, exitCode = 0 } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        // Clean up process resources
        this.memoryManager.free(process.memory);

        // Close all file descriptors
        for (const [fd, file] of process.fds) {
            this.fileSystem.close(file);
        }

        // Notify parent
        const parent = this.processTable.get(process.ppid);
        if (parent) {
            this.ipcManager.send(process.ppid, {
                type: 'SIGCHLD',
                pid: pid,
                exitCode: exitCode
            });
        }

        // Remove from process table and scheduler
        this.processTable.delete(pid);
        this.scheduler.removeProcess(pid);
        this.resources.processCount--;

        // Close associated window
        if (process.windowId) {
            this.windowManager.closeWindow(process.windowId);
        }

        return { success: true, exitCode };
    }

    syscall_wait(args) {
        const { pid, targetPid = -1 } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        // Wait for specific child or any child
        return new Promise((resolve) => {
            const checkChild = () => {
                for (const [childPid, child] of this.processTable) {
                    if (child.ppid === pid && child.state === 'zombie') {
                        if (targetPid === -1 || targetPid === childPid) {
                            const exitCode = child.exitCode;
                            this.processTable.delete(childPid);
                            resolve({ pid: childPid, exitCode });
                            return;
                        }
                    }
                }
                setTimeout(checkChild, 100);
            };
            checkChild();
        });
    }

    syscall_kill(args) {
        const { pid, signal } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        switch (signal) {
            case 'SIGTERM':
            case 'SIGKILL':
                return this.syscall_exit({ pid, exitCode: 128 + 9 });
            case 'SIGSTOP':
                process.state = 'stopped';
                this.scheduler.suspendProcess(pid);
                break;
            case 'SIGCONT':
                process.state = 'ready';
                this.scheduler.resumeProcess(pid);
                break;
            default:
                this.ipcManager.send(pid, { type: signal });
        }

        return { success: true };
    }

    syscall_getpid(args) {
        return { pid: args.pid || this.scheduler.getCurrentPid() };
    }

    syscall_getppid(args) {
        const process = this.processTable.get(args.pid);
        return { ppid: process ? process.ppid : 0 };
    }

    // ==================== File System Calls ====================

    syscall_open(args) {
        const { path, flags = 'r', mode = 0o644 } = args;
        return this.fileSystem.open(path, flags, mode);
    }

    syscall_close(args) {
        return this.fileSystem.close(args.fd);
    }

    syscall_read(args) {
        const { fd, size } = args;
        return this.fileSystem.read(fd, size);
    }

    syscall_write(args) {
        const { fd, data } = args;
        return this.fileSystem.write(fd, data);
    }

    syscall_seek(args) {
        const { fd, offset, whence = 'SET' } = args;
        return this.fileSystem.seek(fd, offset, whence);
    }

    syscall_stat(args) {
        return this.fileSystem.stat(args.path);
    }

    syscall_mkdir(args) {
        const { path, mode = 0o755 } = args;
        return this.fileSystem.mkdir(path, mode);
    }

    syscall_rmdir(args) {
        return this.fileSystem.rmdir(args.path);
    }

    syscall_unlink(args) {
        return this.fileSystem.unlink(args.path);
    }

    syscall_readdir(args) {
        return this.fileSystem.readdir(args.path);
    }

    // ==================== Memory System Calls ====================

    syscall_brk(args) {
        const { pid, addr } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        return this.memoryManager.brk(process.memory, addr);
    }

    syscall_mmap(args) {
        const { pid, length, prot, flags } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        return this.memoryManager.mmap(process.memory, length, prot, flags);
    }

    syscall_munmap(args) {
        const { pid, addr, length } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        return this.memoryManager.munmap(process.memory, addr, length);
    }

    // ==================== IPC System Calls ====================

    syscall_pipe(args) {
        return this.ipcManager.createPipe();
    }

    syscall_msgget(args) {
        return this.ipcManager.createMessageQueue(args.key);
    }

    syscall_msgsnd(args) {
        const { mqid, message, msgtype } = args;
        return this.ipcManager.sendMessage(mqid, message, msgtype);
    }

    syscall_msgrcv(args) {
        const { mqid, msgtype } = args;
        return this.ipcManager.receiveMessage(mqid, msgtype);
    }

    syscall_shmget(args) {
        const { key, size, flags } = args;
        return this.ipcManager.createSharedMemory(key, size, flags);
    }

    syscall_shmat(args) {
        const { shmid, addr, flags } = args;
        return this.ipcManager.attachSharedMemory(shmid, addr, flags);
    }

    syscall_shmdt(args) {
        return this.ipcManager.detachSharedMemory(args.addr);
    }

    // ==================== Window System Calls ====================

    syscall_createWindow(args) {
        const { pid, title, width, height, x, y, content } = args;
        const process = this.processTable.get(pid);

        if (!process) {
            return { error: 'ESRCH' };
        }

        const windowId = this.windowManager.createWindow({
            title: title || process.name,
            width: width || 800,
            height: height || 600,
            x: x,
            y: y,
            content: content,
            pid: pid
        });

        process.windowId = windowId;
        return { windowId };
    }

    syscall_destroyWindow(args) {
        return this.windowManager.closeWindow(args.windowId);
    }

    syscall_updateWindow(args) {
        const { windowId, content } = args;
        return this.windowManager.updateContent(windowId, content);
    }

    // ==================== Driver Initialization ====================

    async initDrivers() {
        this.drivers = {
            display: new DisplayDriver(this),
            keyboard: new KeyboardDriver(this),
            mouse: new MouseDriver(this),
            storage: new StorageDriver(this)
        };

        for (const [name, driver] of Object.entries(this.drivers)) {
            await driver.init();
            this.log('DRIVER', `${name} driver initialized`);
        }

        return true;
    }

    // ==================== System Services ====================

    async startSystemServices() {
        // Start init process (PID 1)
        const initProcess = {
            pid: 1,
            ppid: 0,
            name: 'init',
            state: 'running',
            priority: 0,
            memory: this.memoryManager.allocate('init', 1024 * 1024),
            fds: new Map(),
            env: {
                PATH: '/bin:/usr/bin',
                HOME: '/root',
                USER: 'root',
                SHELL: '/bin/sh'
            },
            cwd: '/',
            created: Date.now()
        };

        this.processTable.set(1, initProcess);
        this.resources.processCount++;

        // Start system daemon
        await this.spawnSystemProcess('systemd', 2);

        // Start desktop service
        await this.spawnSystemProcess('desktop', 3);

        return true;
    }

    async spawnSystemProcess(name, pid) {
        const process = {
            pid: pid,
            ppid: 1,
            name: name,
            state: 'running',
            priority: 1,
            memory: this.memoryManager.allocate(name, 1024 * 512),
            fds: new Map(),
            env: { PATH: '/bin', HOME: '/root' },
            cwd: '/',
            created: Date.now()
        };

        this.processTable.set(pid, process);
        this.scheduler.addProcess(process);
        this.resources.processCount++;

        return process;
    }

    // ==================== Kernel Main Loop ====================

    startKernelLoop() {
        const tick = () => {
            const now = Date.now();
            const delta = now - this.state.lastTick;
            this.state.lastTick = now;
            this.state.uptime += delta;

            // Process event queue
            this.processEvents();

            // Update scheduler
            this.scheduler.tick(delta);

            // Update resource statistics
            this.updateResourceStats();

            // Request next frame
            requestAnimationFrame(tick);
        };

        requestAnimationFrame(tick);
    }

    processEvents() {
        while (this.eventQueue.length > 0) {
            const event = this.eventQueue.shift();
            this.handleEvent(event);
        }
    }

    handleEvent(event) {
        const handlers = this.interruptVectors.get(event.type) || [];
        for (const handler of handlers) {
            try {
                handler(event.data);
            } catch (error) {
                this.log('EVENT', `Handler error: ${error.message}`);
            }
        }
    }

    updateResourceStats() {
        this.resources.usedMemory = this.memoryManager.getUsedMemory();
        this.resources.cpuUsage = this.scheduler.getCpuUsage();
        this.resources.processCount = this.processTable.size;
    }

    // ==================== Utility Methods ====================

    loadProgram(path) {
        // In browser environment, programs are JavaScript modules
        const programs = {
            '/bin/sh': ShellProgram,
            '/bin/terminal': TerminalApp,
            '/bin/filemanager': FileManagerApp,
            '/bin/texteditor': TextEditorApp,
            '/bin/calculator': CalculatorApp,
            '/bin/settings': SettingsApp
        };

        return programs[path] || null;
    }

    log(category, message) {
        const entry = {
            timestamp: Date.now(),
            category: category,
            message: message
        };

        this.logBuffer.push(entry);

        if (this.logBuffer.length > this.maxLogSize) {
            this.logBuffer.shift();
        }

        console.log(`[${category}] ${message}`);
    }

    panic(message) {
        this.log('PANIC', message);
        this.state.initialized = false;

        // Display kernel panic screen
        document.body.innerHTML = `
            <div style="background: #0000AA; color: white; padding: 50px; font-family: monospace; height: 100vh;">
                <h1>KERNEL PANIC</h1>
                <p>${message}</p>
                <p>System halted. Please refresh the page to restart.</p>
                <pre>${new Error().stack}</pre>
            </div>
        `;

        throw new Error(`Kernel Panic: ${message}`);
    }

    emit(eventName, data = {}) {
        this.eventQueue.push({ type: eventName, data });
    }

    on(eventName, handler) {
        if (!this.interruptVectors.has(eventName)) {
            this.interruptVectors.set(eventName, []);
        }
        this.interruptVectors.get(eventName).push(handler);
    }

    getSystemInfo() {
        return {
            version: '2.0.0',
            uptime: this.state.uptime,
            runLevel: this.state.runLevel,
            resources: { ...this.resources },
            processCount: this.processTable.size
        };
    }
}