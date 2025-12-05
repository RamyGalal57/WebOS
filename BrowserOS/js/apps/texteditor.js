class TextEditorApp {
    constructor(kernel, pid) {
        this.kernel = kernel;
        this.pid = pid;
        this.windowId = this.kernel.syscall(0x40, {
            pid: this.pid,
            title: 'Text Editor',
            width: 600,
            height: 450,
            content: `<textarea class="text-editor-textarea"></textarea>`
        });
    }
}