/**
 * Window Manager
 * Handles window creation, rendering, and user interaction
 */

class WindowManager {
    constructor(kernel) {
        this.kernel = kernel;
        this.windows = new Map();
        this.nextWindowId = 1;
        this.activeWindow = null;
        this.desktop = document.getElementById('desktop');
        this.zIndexCounter = 100;

        this.init();
    }

    async init() {
        // Event listeners for window interaction
        document.addEventListener('mousedown', this.handleMouseDown.bind(this));
        document.addEventListener('mouseup', this.handleMouseUp.bind(this));
        document.addEventListener('mousemove', this.handleMouseMove.bind(this));
    }

    createWindow(options) {
        const windowId = this.nextWindowId++;

        const windowEl = document.createElement('div');
        windowEl.className = 'window';
        windowEl.style.width = options.width + 'px';
        windowEl.style.height = options.height + 'px';
        windowEl.style.left = (options.x || (window.innerWidth - options.width) / 2) + 'px';
        windowEl.style.top = (options.y || (window.innerHeight - options.height) / 2) + 'px';
        windowEl.dataset.id = windowId;

        const headerEl = document.createElement('div');
        headerEl.className = 'window-header';

        const titleEl = document.createElement('span');
        titleEl.className = 'window-title';
        titleEl.textContent = options.title;

        const controlsEl = document.createElement('div');
        controlsEl.className = 'window-controls';
        const closeBtn = document.createElement('button');
        closeBtn.textContent = 'X';
        closeBtn.onclick = () => this.closeWindow(windowId);
        controlsEl.appendChild(closeBtn);

        headerEl.appendChild(titleEl);
        headerEl.appendChild(controlsEl);

        const bodyEl = document.createElement('div');
        bodyEl.className = 'window-body';
        bodyEl.innerHTML = options.content || '';

        windowEl.appendChild(headerEl);
        windowEl.appendChild(bodyEl);

        this.desktop.appendChild(windowEl);

        const window = {
            id: windowId,
            el: windowEl,
            header: headerEl,
            body: bodyEl,
            pid: options.pid,
            state: 'open',
            isDragging: false,
            dragOffset: { x: 0, y: 0 }
        };

        this.windows.set(windowId, window);
        this.focusWindow(windowId);

        return windowId;
    }

    closeWindow(windowId) {
        const window = this.windows.get(windowId);
        if (!window) return false;

        this.desktop.removeChild(window.el);
        this.windows.delete(windowId);

        if (this.activeWindow === windowId) {
            this.activeWindow = null;
        }

        // Notify the process that its window was closed
        if (window.pid) {
            this.kernel.syscall(0x05, { pid: window.pid, signal: 'SIGTERM' });
        }

        return true;
    }

    focusWindow(windowId) {
        if (this.activeWindow === windowId) return;

        if (this.activeWindow) {
            const oldWindow = this.windows.get(this.activeWindow);
            if (oldWindow) {
                oldWindow.el.style.zIndex = oldWindow.zIndex;
            }
        }

        const newWindow = this.windows.get(windowId);
        if (newWindow) {
            newWindow.zIndex = this.zIndexCounter++;
            newWindow.el.style.zIndex = newWindow.zIndex;
            this.activeWindow = windowId;
        }
    }

    updateContent(windowId, content) {
        const window = this.windows.get(windowId);
        if (window) {
            window.body.innerHTML = content;
            return true;
        }
        return false;
    }

    handleMouseDown(e) {
        const windowEl = e.target.closest('.window');
        if (!windowEl) return;

        const windowId = parseInt(windowEl.dataset.id, 10);
        this.focusWindow(windowId);

        if (e.target.closest('.window-header')) {
            const window = this.windows.get(windowId);
            window.isDragging = true;
            const rect = window.el.getBoundingClientRect();
            window.dragOffset.x = e.clientX - rect.left;
            window.dragOffset.y = e.clientY - rect.top;
        }
    }

    handleMouseUp(e) {
        for (const window of this.windows.values()) {
            window.isDragging = false;
        }
    }

    handleMouseMove(e) {
        if (!this.activeWindow) return;

        const window = this.windows.get(this.activeWindow);
        if (window && window.isDragging) {
            const x = e.clientX - window.dragOffset.x;
            const y = e.clientY - window.dragOffset.y;
            window.el.style.left = x + 'px';
            window.el.style.top = y + 'px';
        }
    }
}
