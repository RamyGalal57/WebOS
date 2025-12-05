/**
 * BrowserOS Kernel - Core System Implementation
 * Manages all system resources and provides abstraction layer
 */
class Kernel {
    constructor() {
        this.version = '0.1.0';
        this.state = 'INITIALIZING';
        this.modules = new Map();
        this.syscalls = new Map();
        this.interrupts = new Map();
        this.bootTime = null;

        // Core subsystems
        this.processManager = null;
        this.memoryManager = null;
        this.fileSystem = null;
        this.scheduler = null;
        this.driverManager = null;

        // System configuration
        this.config = {
            maxProcesses: 256,
            memoryLimit: 512 * 1024 * 1024, // 512MB virtual memory
            schedulerQuantum: 50, // ms
            enableLogging: true
        };

        this._initSystemCalls();
    }

    /**
     * Boot sequence - initializes all kernel subsystems
     */
    async boot() {
        this.bootTime = performance.now();
        this.log('Kernel', 'Starting boot sequence...');

        try {
            // Phase 1: Core initialization
            await this._initMemoryManager();
            await this._initProcessManager();
            await this._initScheduler();

            // Phase 2: Storage initialization
            await this._initFileSystem();

            // Phase 3: Driver initialization
            await this._initDrivers();

            // Phase 4: System services
            await this._initSystemServices();

            this.state = 'RUNNING';
            this.log('Kernel', `Boot completed in ${(performance.now() - this.bootTime).toFixed(2)}ms`);

            // Emit boot complete event
            this._emit('kernelReady', { bootTime: this.bootTime });

            return true;
        } catch (error) {
            this.state = 'PANIC';
            this.panic(`Boot failed: ${error.message}`);
            return false;
        }
    }

    /**
     * Initialize memory management subsystem
     */
    async _initMemoryManager() {
        this.log('Kernel', 'Initializing memory manager...');
        this.memoryManager = new MemoryManager(this.config.memoryLimit);
        await this.memoryManager.initialize();
        this.modules.set('memory', this.memoryManager);
    }

    /**
     * Initialize process management subsystem
     */
    async _initProcessManager() {
        this.log('Kernel', 'Initializing process manager...');
        this.processManager = new ProcessManager(this, this.config.maxProcesses);
        await this.processManager.initialize();
        this.modules.set('process', this.processManager);
    }

    /**
     * Initialize scheduler
     */
    async _initScheduler() {
        this.log('Kernel', 'Initializing scheduler...');
        this.scheduler = new Scheduler(this, this.config.schedulerQuantum);
        await this.scheduler.initialize();
        this.modules.set('scheduler', this.scheduler);
    }

    /**
     * Initialize virtual file system
     */
    async _initFileSystem() {
        this.log('Kernel', 'Initializing file system...');
        this.fileSystem = new VirtualFileSystem();
        await this.fileSystem.initialize();
        await this._createDefaultFileStructure();
        this.modules.set('filesystem', this.fileSystem);
    }

    /**
     * Create default directory structure
     */
    async _createDefaultFileStructure() {
        const defaultDirs = [
            '/home',
            '/home/user',
            '/home/user/Documents',
            '/home/user/Downloads',
            '/home/user/Desktop',
            '/system',
            '/system/bin',
            '/system/lib',
            '/system/config',
            '/tmp',
            '/var',
            '/var/log'
        ];

        for (const dir of defaultDirs) {
            await this.fileSystem.mkdir(dir, { recursive: true });
        }

        // Create default files
        await this.fileSystem.writeFile('/system/config/kernel.conf', JSON.stringify(this.config, null, 2));
        await this.fileSystem.writeFile('/home/user/Desktop/README.txt', 'Welcome to BrowserOS!');
    }

    /**
     * Initialize hardware drivers
     */
    async _initDrivers() {
        this.log('Kernel', 'Initializing drivers...');
        this.driverManager = new DriverManager(this);

        // Register core drivers
        await this.driverManager.register(new DisplayDriver());
        await this.driverManager.register(new KeyboardDriver());
        await this.driverManager.register(new MouseDriver());
        await this.driverManager.register(new AudioDriver());
        await this.driverManager.register(new StorageDriver());

        this.modules.set('drivers', this.driverManager);
    }

    /**
     * Initialize system services
     */
    async _initSystemServices() {
        this.log('Kernel', 'Starting system services...');

        // Window manager service
        this.windowManager = new WindowManager(this);
        await this.windowManager.initialize();

        // Desktop environment service
        this.desktop = new DesktopEnvironment(this);
        await this.desktop.initialize();
    }

    /**
     * Register system call handler
     */
    registerSyscall(name, handler) {
        this.syscalls.set(name, handler);
    }

    /**
     * Execute system call
     */
    async syscall(name, ...args) {
        const handler = this.syscalls.get(name);
        if (!handler) {
            throw new Error(`Unknown syscall: ${name}`);
        }
        return await handler.apply(this, args);
    }

    /**
     * Initialize core system calls
     */
    _initSystemCalls() {
        // Process syscalls
        this.registerSyscall('fork', (pid) => this.processManager.fork(pid));
        this.registerSyscall('exec', (path, args) => this.processManager.exec(path, args));
        this.registerSyscall('exit', (code) => this.processManager.exit(code));
        this.registerSyscall('kill', (pid, signal) => this.processManager.kill(pid, signal));
        this.registerSyscall('getpid', () => this.processManager.getCurrentPid());

        // File syscalls
        this.registerSyscall('open', (path, flags) => this.fileSystem.open(path, flags));
        this.registerSyscall('read', (fd, size) => this.fileSystem.read(fd, size));
        this.registerSyscall('write', (fd, data) => this.fileSystem.write(fd, data));
        this.registerSyscall('close', (fd) => this.fileSystem.close(fd));
        this.registerSyscall('stat', (path) => this.fileSystem.stat(path));

        // Memory syscalls
        this.registerSyscall('mmap', (size) => this.memoryManager.allocate(size));
        this.registerSyscall('munmap', (addr) => this.memoryManager.free(addr));
    }

    /**
     * Register interrupt handler
     */
    registerInterrupt(irq, handler) {
        if (!this.interrupts.has(irq)) {
            this.interrupts.set(irq, []);
        }
        this.interrupts.get(irq).push(handler);
    }

    /**
     * Handle interrupt
     */
    handleInterrupt(irq, data) {
        const handlers = this.interrupts.get(irq);
        if (handlers) {
            for (const handler of handlers) {
                try {
                    handler(data);
                } catch (e) {
                    this.log('Interrupt', `Handler error for IRQ ${irq}: ${e.message}`);
                }
            }
        }
    }

    /**
     * Kernel panic - unrecoverable error
     */
    panic(message) {
        console.error(`KERNEL PANIC: ${message}`);
        this.state = 'PANIC';

        // Display panic screen
        document.body.innerHTML = `
            <div style="background: #0000AA; color: white; font-family: monospace;
                        padding: 50px; height: 100vh; box-sizing: border-box;">
                <h1>KERNEL PANIC</h1>
                <p>${message}</p>
                <p>System halted. Please refresh to reboot.</p>
                <pre>${new Error().stack}</pre>
            </div>
        `;
    }

    /**
     * System logging
     */
    log(subsystem, message) {
        if (this.config.enableLogging) {
            const timestamp = new Date().toISOString();
            console.log(`[${timestamp}] [${subsystem}] ${message}`);

            // Also write to system log file if filesystem is ready
            if (this.fileSystem && this.state === 'RUNNING') {
                const logEntry = `[${timestamp}] [${subsystem}] ${message}\n`;
                this.fileSystem.appendFile('/var/log/kernel.log', logEntry).catch(() => {});
            }
        }
    }

    /**
     * Event emission
     */
    _emit(event, data) {
        window.dispatchEvent(new CustomEvent(`kernel:${event}`, { detail: data }));
    }

    /**
     * Get system information
     */
    getSystemInfo() {
        return {
            version: this.version,
            state: this.state,
            uptime: performance.now() - this.bootTime,
            memory: this.memoryManager?.getStats(),
            processes: this.processManager?.getStats(),
            loadedModules: Array.from(this.modules.keys())
        };
    }
}

// Export as global singleton
window.kernel = new Kernel();
