/**
 * Window State
 */
const WindowState = {
    NORMAL: 'normal',
    MINIMIZED: 'minimized',
    MAXIMIZED: 'maximized',
    FULLSCREEN: 'fullscreen'
};

/**
 * Window class representing a desktop window
 */
class Window {
    constructor(options = {}) {
        this.id = options.id || `window-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        this.title = options.title || 'Untitled';
        this.icon = options.icon || 'default';
        this.processId = options.processId || null;

        // Geometry
        this.x = options.x || 100;
        this.y = options.y || 100;
        this.width = options.width || 400;
        this.height = options.height || 300;
        this.minWidth = options.minWidth || 200;
        this.minHeight = options.minHeight || 150;
        this.maxWidth = options.maxWidth || Infinity;
        this.maxHeight = options.maxHeight || Infinity;

        // State
        this.state = WindowState.NORMAL;
        this.focused = false;
        this.resizable = options.resizable !== false;
        this.draggable = options.draggable !== false;
        this.closable = options.closable !== false;
        this.minimizable = options.minimizable !== false;
        this.maximizable = options.maximizable !== false;

        // Saved position for restore from maximize
        this.savedGeometry = null;

        // Z-index
        this.zIndex = 100;

        // DOM elements
        this.element = null;
        this.titleBar = null;
        this.content = null;

        // Callbacks
        this.onClose = options.onClose || null;
        this.onFocus = options.onFocus || null;
        this.onBlur = options.onBlur || null;
        this.onResize = options.onResize || null;
        this.onMove = options.onMove || null;

        this._create();
    }

    /**
     * Create window DOM structure
     */
    _create() {
        this.element = document.createElement('div');
        this.element.className = 'window';
        this.element.id = this.id;
        this.element.style.cssText = `
            position: absolute;
            left: ${this.x}px;
            top: ${this.y}px;
            width: ${this.width}px;
            height: ${this.height}px;
            z-index: ${this.zIndex};
        `;

        // Title bar
        this.titleBar = document.createElement('div');
        this.titleBar.className = 'window-titlebar';
        this.titleBar.innerHTML = `
            <div class="window-icon">
                <img src="assets/icons/${this.icon}.png" alt="" onerror="this.src='assets/icons/default.png'">
            </div>
            <div class="window-title">${this.title}</div>
            <div class="window-controls">
                ${this.minimizable ? '<button class="window-btn minimize" title="Minimize">−</button>' : ''}
                ${this.maximizable ? '<button class="window-btn maximize" title="Maximize">□</button>' : ''}
                ${this.closable ? '<button class="window-btn close" title="Close">×</button>' : ''}
            </div>
        `;

        // Content area
        this.content = document.createElement('div');
        this.content.className = 'window-content';

        // Resize handles
        if (this.resizable) {
            const handles = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
            for (const handle of handles) {
                const el = document.createElement('div');
                el.className = `resize-handle resize-${handle}`;
                el.dataset.direction = handle;
                this.element.appendChild(el);
            }
        }

        this.element.appendChild(this.titleBar);
        this.element.appendChild(this.content);

        this._bindEvents();
    }

    /**
     * Bind window events
     */
    _bindEvents() {
        // Window focus
        this.element.addEventListener('mousedown', (e) => {
            if (!e.target.classList.contains('window-btn')) {
                this.focus();
            }
        });

        // Title bar controls
        this.titleBar.querySelector('.minimize')?.addEventListener('click', () => this.minimize());
        this.titleBar.querySelector('.maximize')?.addEventListener('click', () => this.toggleMaximize());
        this.titleBar.querySelector('.close')?.addEventListener('click', () => this.close());

        // Double click to maximize
        this.titleBar.addEventListener('dblclick', (e) => {
            if (!e.target.classList.contains('window-btn')) {
                this.toggleMaximize();
            }
        });

        // Dragging
        if (this.draggable) {
            this._initDrag();
        }

        // Resizing
        if (this.resizable) {
            this._initResize();
        }
    }

    /**
     * Initialize drag functionality
     */
    _initDrag() {
        let isDragging = false;
        let dragOffset = { x: 0, y: 0 };

        this.titleBar.addEventListener('mousedown', (e) => {
            if (e.target.classList.contains('window-btn')) return;
            if (this.state === WindowState.MAXIMIZED) return;

            isDragging = true;
            dragOffset.x = e.clientX - this.x;
            dragOffset.y = e.clientY - this.y;

            this.element.classList.add('dragging');
        });

        document.addEventListener('mousemove', (e) => {
            if (!isDragging) return;

            this.x = Math.max(0, e.clientX - dragOffset.x);
            this.y = Math.max(0, e.clientY - dragOffset.y);

            this.element.style.left = `${this.x}px`;
            this.element.style.top = `${this.y}px`;

            this.onMove?.({ x: this.x, y: this.y });
        });

        document.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                this.element.classList.remove('dragging');
            }
        });
    }

    /**
     * Initialize resize functionality
     */
    _initResize() {
        let isResizing = false;
        let resizeDirection = '';
        let startPos = { x: 0, y: 0 };
        let startSize = { width: 0, height: 0 };
        let startOffset = { x: 0, y: 0 };

        this.element.querySelectorAll('.resize-handle').forEach(handle => {
            handle.addEventListener('mousedown', (e) => {
                if (this.state === WindowState.MAXIMIZED) return;

                isResizing = true;
                resizeDirection = handle.dataset.direction;
                startPos = { x: e.clientX, y: e.clientY };
                startSize = { width: this.width, height: this.height };
                startOffset = { x: this.x, y: this.y };

                this.element.classList.add('resizing');
                e.stopPropagation();
            });
        });

        document.addEventListener('mousemove', (e) => {
            if (!isResizing) return;

            const dx = e.clientX - startPos.x;
            const dy = e.clientY - startPos.y;

            let newWidth = this.width;
            let newHeight = this.height;
            let newX = this.x;
            let newY = this.y;

            if (resizeDirection.includes('e')) {
                newWidth = Math.min(Math.max(startSize.width + dx, this.minWidth), this.maxWidth);
            }
            if (resizeDirection.includes('w')) {
                const proposedWidth = startSize.width - dx;
                if (proposedWidth >= this.minWidth && proposedWidth <= this.maxWidth) {
                    newWidth = proposedWidth;
                    newX = startOffset.x + dx;
                }
            }
            if (resizeDirection.includes('s')) {
                newHeight = Math.min(Math.max(startSize.height + dy, this.minHeight), this.maxHeight);
            }
            if (resizeDirection.includes('n')) {
                const proposedHeight = startSize.height - dy;
                if (proposedHeight >= this.minHeight && proposedHeight <= this.maxHeight) {
                    newHeight = proposedHeight;
                    newY = startOffset.y + dy;
                }
            }

            this.resize(newWidth, newHeight);
            this.move(newX, newY);
        });

        document.addEventListener('mouseup', () => {
            if (isResizing) {
                isResizing = false;
                this.element.classList.remove('resizing');
            }
        });
    }

    /**
     * Focus window
     */
    focus() {
        if (this.state === WindowState.MINIMIZED) {
            this.restore();
        }

        this.focused = true;
        this.element.classList.add('focused');
        this.onFocus?.();

        return this;
    }

    /**
     * Blur window
     */
    blur() {
        this.focused = false;
        this.element.classList.remove('focused');
        this.onBlur?.();

        return this;
    }

    /**
     * Move window
     */
    move(x, y) {
        this.x = x;
        this.y = y;
        this.element.style.left = `${x}px`;
        this.element.style.top = `${y}px`;

        return this;
    }

    /**
     * Resize window
     */
    resize(width, height) {
        this.width = Math.min(Math.max(width, this.minWidth), this.maxWidth);
        this.height = Math.min(Math.max(height, this.minHeight), this.maxHeight);
        this.element.style.width = `${this.width}px`;
        this.element.style.height = `${this.height}px`;

        this.onResize?.({ width: this.width, height: this.height });

        return this;
    }

    /**
     * Minimize window
     */
    minimize() {
        this.savedGeometry = { x: this.x, y: this.y, width: this.width, height: this.height };
        this.state = WindowState.MINIMIZED;
        this.element.classList.add('minimized');
        this.blur();

        return this;
    }

    /**
     * Maximize window
     */
    maximize() {
        this.savedGeometry = { x: this.x, y: this.y, width: this.width, height: this.height };
        this.state = WindowState.MAXIMIZED;

        const desktop = document.getElementById('desktop');
        const taskbar = document.getElementById('taskbar');
        const taskbarHeight = taskbar ? taskbar.offsetHeight : 40;

        this.move(0, 0);
        this.resize(desktop.offsetWidth, desktop.offsetHeight - taskbarHeight);
        this.element.classList.add('maximized');

        return this;
    }

    /**
     * Toggle maximize state
     */
    toggleMaximize() {
        if (this.state === WindowState.MAXIMIZED) {
            this.restore();
        } else {
            this.maximize();
        }

        return this;
    }

    /**
     * Restore window from minimized/maximized
     */
    restore() {
        if (this.savedGeometry) {
            this.move(this.savedGeometry.x, this.savedGeometry.y);
            this.resize(this.savedGeometry.width, this.savedGeometry.height);
            this.savedGeometry = null;
        }

        this.state = WindowState.NORMAL;
        this.element.classList.remove('minimized', 'maximized');

        return this;
    }

    /**
     * Close window
     */
    close() {
        this.onClose?.();
        this.element.remove();
    }

    /**
     * Set window title
     */
    setTitle(title) {
        this.title = title;
        this.titleBar.querySelector('.window-title').textContent = title;

        return this;
    }

    /**
     * Set window content
     */
    setContent(content) {
        if (typeof content === 'string') {
            this.content.innerHTML = content;
        } else if (content instanceof Element) {
            this.content.innerHTML = '';
            this.content.appendChild(content);
        }

        return this;
    }

    /**
     * Set z-index
     */
    setZIndex(zIndex) {
        this.zIndex = zIndex;
        this.element.style.zIndex = zIndex;

        return this;
    }
}

/**
 * Window Manager - Manages all windows
 */
class WindowManager {
    constructor(kernel) {
        this.kernel = kernel;
        this.windows = new Map();
        this.activeWindow = null;
        this.zIndexCounter = 100;
        this.container = null;
    }

    async initialize() {
        this.container = document.getElementById('desktop') || document.body;

        // Global keyboard shortcuts
        document.addEventListener('keydown', (e) => this._handleKeyboard(e));

        this.kernel.log('WindowManager', 'Initialized');
    }

    /**
     * Create new window
     */
    createWindow(options = {}) {
        const window = new Window({
            ...options,
            onClose: () => {
                this.windows.delete(window.id);
                if (this.activeWindow === window) {
                    this.activeWindow = null;
                    this._focusTopWindow();
                }
                this.kernel._emit('windowClosed', { windowId: window.id });
                options.onClose?.();
            },
            onFocus: () => {
                this._setActiveWindow(window);
                options.onFocus?.();
            }
        });

        this.windows.set(window.id, window);
        this.container.appendChild(window.element);

        window.setZIndex(++this.zIndexCounter);
        window.focus();

        this.kernel._emit('windowCreated', { windowId: window.id, title: window.title });

        return window;
    }

    /**
     * Close window by ID
     */
    closeWindow(windowId) {
        const window = this.windows.get(windowId);
        if (window) {
            window.close();
        }
    }

    /**
     * Get window by ID
     */
    getWindow(windowId) {
        return this.windows.get(windowId);
    }

    /**
     * Get all windows
     */
    getAllWindows() {
        return Array.from(this.windows.values());
    }

    /**
     * Set active window
     */
    _setActiveWindow(window) {
        if (this.activeWindow === window) return;

        if (this.activeWindow) {
            this.activeWindow.blur();
        }

        this.activeWindow = window;
        window.setZIndex(++this.zIndexCounter);

        // Directly manage the focus state without causing recursion
        if (window.state === WindowState.MINIMIZED) {
            window.restore();
        }
        window.focused = true;
        window.element.classList.add('focused');
        // The onFocus callback is now only for external listeners, not for the manager itself.
        // options.onFocus will still be called from the constructor setup.
    }

    /**
     * Focus the top-most window
     */
    _focusTopWindow() {
        let topWindow = null;
        let maxZ = -1;

        for (const w of this.windows.values()) {
            if (w.zIndex > maxZ) {
                maxZ = w.zIndex;
                topWindow = w;
            }
        }

        if (topWindow) {
            topWindow.focus();
        }
    }

    /**
     * Handle global keyboard shortcuts
     */
    _handleKeyboard(e) {
        // Example: Alt+Tab for window switching
        if (e.altKey && e.key === 'Tab') {
            e.preventDefault();
            this._cycleWindows();
        }
    }

    /**
     * Cycle through open windows
     */
    _cycleWindows() {
        const windows = Array.from(this.windows.values()).sort((a, b) => a.zIndex - b.zIndex);
        if (windows.length < 2) return;

        const currentIndex = this.activeWindow ? windows.indexOf(this.activeWindow) : -1;
        const nextIndex = (currentIndex + 1) % windows.length;

        windows[nextIndex].focus();
    }
}
