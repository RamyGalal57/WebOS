class MouseDriver {
    constructor(kernel) {
        this.kernel = kernel;
    }

    async init() {
        console.log("Mouse driver initialized");
        window.addEventListener('mousedown', (e) => {
            this.kernel.emit('mouse:mousedown', { x: e.clientX, y: e.clientY, button: e.button });
        });
        window.addEventListener('mouseup', (e) => {
            this.kernel.emit('mouse:mouseup', { x: e.clientX, y: e.clientY, button: e.button });
        });
        window.addEventListener('mousemove', (e) => {
            this.kernel.emit('mouse:mousemove', { x: e.clientX, y: e.clientY });
        });
    }
}
