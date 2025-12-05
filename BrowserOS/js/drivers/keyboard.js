class KeyboardDriver {
    constructor(kernel) {
        this.kernel = kernel;
    }

    async init() {
        console.log("Keyboard driver initialized");
        window.addEventListener('keydown', (e) => {
            this.kernel.emit('keyboard:keydown', { key: e.key, code: e.code });
        });
    }
}
