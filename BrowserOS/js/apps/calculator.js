class CalculatorApp {
    constructor(kernel, pid) {
        this.kernel = kernel;
        this.pid = pid;
        this.windowId = this.kernel.syscall(0x40, {
            pid: this.pid,
            title: 'Calculator',
            width: 300,
            height: 400,
            content: `<div class="calculator-display">0</div><div class="calculator-buttons"></div>`
        });
    }
}