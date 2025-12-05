class TerminalApp {
    constructor(kernel, pid) {
        this.kernel = kernel;
        this.pid = pid;
        this.windowId = this.kernel.syscall(0x40, {
            pid: this.pid,
            title: 'Terminal',
            width: 640,
            height: 480,
            content: `<div class="terminal-output"></div><div class="terminal-input"><span class="prompt">$</span> <input type="text"></div>`
        });
    }
}