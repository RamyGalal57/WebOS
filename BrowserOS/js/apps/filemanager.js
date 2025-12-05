class FileManagerApp {
    constructor(kernel, pid) {
        this.kernel = kernel;
        this.pid = pid;
        this.windowId = this.kernel.syscall(0x40, {
            pid: this.pid,
            title: 'File Manager',
            width: 700,
            height: 500,
            content: `<div class="file-manager-sidebar"></div><div class="file-manager-main"></div>`
        });
    }
}