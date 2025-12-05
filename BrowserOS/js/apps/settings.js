class SettingsApp {
    constructor(kernel, pid) {
        this.kernel = kernel;
        this.pid = pid;
        this.windowId = this.kernel.syscall(0x40, {
            pid: this.pid,
            title: 'Settings',
            width: 500,
            height: 400,
            content: `<div class="settings-sidebar"></div><div class="settings-main"></div>`
        });
    }
}