/**
 * File node types
 */
const FileType = {
    FILE: 'file',
    DIRECTORY: 'directory',
    SYMLINK: 'symlink',
    DEVICE: 'device'
};

/**
 * File System Node
 */
class FSNode {
    constructor(name, type, parent = null) {
        this.name = name;
        this.type = type;
        this.parent = parent;
        this.children = type === FileType.DIRECTORY ? new Map() : null;
        this.content = type === FileType.FILE ? '' : null;
        this.size = 0;
        this.permissions = 0o755;
        this.owner = 'user';
        this.group = 'user';
        this.createdAt = Date.now();
        this.modifiedAt = Date.now();
        this.accessedAt = Date.now();
        this.metadata = {};
    }

    getPath() {
        const parts = [];
        let node = this;
        while (node && node.name !== '/') {
            parts.unshift(node.name);
            node = node.parent;
        }
        return '/' + parts.join('/');
    }
}

/**
 * Virtual File System
 */
class VirtualFileSystem {
    constructor() {
        this.root = null;
        this.openFiles = new Map();
        this.fdCounter = 3; // 0, 1, 2 reserved for stdin, stdout, stderr
        this.watchers = new Map();

        // Storage backend
        this.storage = null;
        this.persistenceEnabled = true;
    }

    async initialize() {
        // Create root directory
        this.root = new FSNode('/', FileType.DIRECTORY, null);
        this.root.parent = this.root; // Root is its own parent

        // Initialize IndexedDB storage
        if (this.persistenceEnabled) {
            await this._initStorage();
            await this._loadFromStorage();
        }

        console.log('[VirtualFileSystem] Initialized');
    }

    /**
     * Initialize IndexedDB storage backend
     */
    async _initStorage() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open('BrowserOS_FS', 1);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.storage = request.result;
                resolve();
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('files')) {
                    db.createObjectStore('files', { keyPath: 'path' });
                }
            };
        });
    }

    /**
     * Load filesystem from storage
     */
    async _loadFromStorage() {
        if (!this.storage) return;

        return new Promise((resolve, reject) => {
            const transaction = this.storage.transaction(['files'], 'readonly');
            const store = transaction.objectStore('files');
            const request = store.getAll();

            request.onsuccess = async () => {
                const files = request.result;
                for (const file of files) {
                    try {
                        if (file.type === FileType.DIRECTORY) {
                            await this.mkdir(file.path, { recursive: true });
                        } else {
                            await this.writeFile(file.path, file.content, { skipPersist: true });
                        }
                    } catch (e) {
                        console.warn(`Failed to restore ${file.path}:`, e);
                    }
                }
                resolve();
            };

            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Persist file to storage
     */
    async _persistFile(path, node) {
        if (!this.storage || !this.persistenceEnabled) return;

        return new Promise((resolve, reject) => {
            const transaction = this.storage.transaction(['files'], 'readwrite');
            const store = transaction.objectStore('files');

            const data = {
                path,
                type: node.type,
                content: node.content,
                permissions: node.permissions,
                createdAt: node.createdAt,
                modifiedAt: node.modifiedAt
            };

            const request = store.put(data);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    /**
     * Resolve path to node
     */
    _resolvePath(path) {
        if (!path.startsWith('/')) {
            throw new Error('Path must be absolute');
        }

        const parts = path.split('/').filter(p => p !== '');
        let current = this.root;

        for (const part of parts) {
            if (part === '.') continue;
            if (part === '..') {
                current = current.parent;
                continue;
            }

            if (current.type !== FileType.DIRECTORY) {
                throw new Error(`Not a directory: ${current.getPath()}`);
            }

            const child = current.children.get(part);
            if (!child) {
                return null;
            }
            current = child;
        }

        return current;
    }

    /**
     * Get parent directory and basename
     */
    _parsePath(path) {
        const normalized = path.replace(/\/+$/, '');
        const lastSlash = normalized.lastIndexOf('/');

        return {
            dirname: lastSlash === 0 ? '/' : normalized.substring(0, lastSlash),
            basename: normalized.substring(lastSlash + 1)
        };
    }

    /**
     * Create directory
     */
    async mkdir(path, options = {}) {
        const { recursive = false, mode = 0o755 } = options;

        if (recursive) {
            const parts = path.split('/').filter(p => p !== '');
            let currentPath = '';

            for (const part of parts) {
                currentPath += '/' + part;
                const existing = this._resolvePath(currentPath);

                if (!existing) {
                    await this.mkdir(currentPath, { recursive: false, mode });
                } else if (existing.type !== FileType.DIRECTORY) {
                    throw new Error(`Not a directory: ${currentPath}`);
                }
            }
            return;
        }

        const { dirname, basename } = this._parsePath(path);
        const parent = this._resolvePath(dirname);

        if (!parent) {
            throw new Error(`Parent directory does not exist: ${dirname}`);
        }

        if (parent.type !== FileType.DIRECTORY) {
            throw new Error(`Not a directory: ${dirname}`);
        }

        if (parent.children.has(basename)) {
            throw new Error(`File exists: ${path}`);
        }

        const node = new FSNode(basename, FileType.DIRECTORY, parent);
        node.permissions = mode;
        parent.children.set(basename, node);

        await this._persistFile(path, node);
        this._notifyWatchers(dirname, 'create', path);
    }

    /**
     * Write file
     */
    async writeFile(path, content, options = {}) {
        const { dirname, basename } = this._parsePath(path);
        let parent = this._resolvePath(dirname);

        // Create parent directories if needed
        if (!parent) {
            await this.mkdir(dirname, { recursive: true });
            parent = this._resolvePath(dirname);
        }

        let node = parent.children.get(basename);

        if (!node) {
            node = new FSNode(basename, FileType.FILE, parent);
            parent.children.set(basename, node);
        } else if (node.type !== FileType.FILE) {
            throw new Error(`Is a directory: ${path}`);
        }

        node.content = content;
        node.size = typeof content === 'string' ? content.length : content.byteLength;
        node.modifiedAt = Date.now();

        if (!options.skipPersist) {
            await this._persistFile(path, node);
        }

        this._notifyWatchers(dirname, 'write', path);
    }

    /**
     * Append to file
     */
    async appendFile(path, content) {
        const node = this._resolvePath(path);

        if (!node) {
            return this.writeFile(path, content);
        }

        if (node.type !== FileType.FILE) {
            throw new Error(`Is a directory: ${path}`);
        }

        node.content += content;
        node.size = node.content.length;
        node.modifiedAt = Date.now();

        await this._persistFile(path, node);
    }

    /**
     * Read file
     */
    async readFile(path, options = {}) {
        const node = this._resolvePath(path);

        if (!node) {
            throw new Error(`File not found: ${path}`);
        }

        if (node.type !== FileType.FILE) {
            throw new Error(`Is a directory: ${path}`);
        }

        node.accessedAt = Date.now();

        if (options.encoding === 'utf8' || options.encoding === 'utf-8') {
            return node.content;
        }

        return node.content;
    }

    /**
     * Read directory
     */
    async readdir(path, options = {}) {
        const node = this._resolvePath(path);

        if (!node) {
            throw new Error(`Directory not found: ${path}`);
        }

        if (node.type !== FileType.DIRECTORY) {
            throw new Error(`Not a directory: ${path}`);
        }

        const entries = Array.from(node.children.keys());

        if (options.withFileTypes) {
            return entries.map(name => ({
                name,
                isFile: () => node.children.get(name).type === FileType.FILE,
                isDirectory: () => node.children.get(name).type === FileType.DIRECTORY,
                isSymbolicLink: () => node.children.get(name).type === FileType.SYMLINK
            }));
        }

        return entries;
    }

    /**
     * Get file stats
     */
    async stat(path) {
        const node = this._resolvePath(path);

        if (!node) {
            throw new Error(`File not found: ${path}`);
        }

        return {
            name: node.name,
            path: node.getPath(),
            type: node.type,
            size: node.size,
            permissions: node.permissions,
            owner: node.owner,
            group: node.group,
            createdAt: new Date(node.createdAt),
            modifiedAt: new Date(node.modifiedAt),
            accessedAt: new Date(node.accessedAt),
            isFile: () => node.type === FileType.FILE,
            isDirectory: () => node.type === FileType.DIRECTORY,
            isSymbolicLink: () => node.type === FileType.SYMLINK
        };
    }

    /**
     * Check if path exists
     */
    async exists(path) {
        return this._resolvePath(path) !== null;
    }

    /**
     * Delete file or directory
     */
    async unlink(path, options = {}) {
        const { recursive = false } = options;
        const { dirname, basename } = this._parsePath(path);
        const parent = this._resolvePath(dirname);
        const node = parent?.children.get(basename);

        if (!node) {
            throw new Error(`File not found: ${path}`);
        }

        if (node.type === FileType.DIRECTORY) {
            if (node.children.size > 0 && !recursive) {
                throw new Error(`Directory not empty: ${path}`);
            }

            if (recursive) {
                for (const childName of node.children.keys()) {
                    await this.unlink(`${path}/${childName}`, { recursive: true });
                }
            }
        }

        parent.children.delete(basename);

        // Remove from storage
        if (this.storage) {
            const transaction = this.storage.transaction(['files'], 'readwrite');
            transaction.objectStore('files').delete(path);
        }

        this._notifyWatchers(dirname, 'delete', path);
    }

    /**
     * Rename/move file
     */
    async rename(oldPath, newPath) {
        const node = this._resolvePath(oldPath);
        if (!node) {
            throw new Error(`File not found: ${oldPath}`);
        }

        // Read and delete old
        const content = node.type === FileType.FILE ? await this.readFile(oldPath) : null;
        await this.unlink(oldPath, { recursive: true });

        // Create new
        if (node.type === FileType.DIRECTORY) {
            await this.mkdir(newPath, { recursive: true });
        } else {
            await this.writeFile(newPath, content);
        }
    }

    /**
     * Copy file
     */
    async copy(srcPath, destPath) {
        const node = this._resolvePath(srcPath);
        if (!node) {
            throw new Error(`File not found: ${srcPath}`);
        }

        if (node.type === FileType.DIRECTORY) {
            await this.mkdir(destPath, { recursive: true });
            const children = await this.readdir(srcPath);
            for (const child of children) {
                await this.copy(`${srcPath}/${child}`, `${destPath}/${child}`);
            }
        } else {
            const content = await this.readFile(srcPath);
            await this.writeFile(destPath, content);
        }
    }

    /**
     * Open file and return file descriptor
     */
    async open(path, flags = 'r') {
        const node = this._resolvePath(path);

        if (flags.includes('r') && !node) {
            throw new Error(`File not found: ${path}`);
        }

        if (!node && (flags.includes('w') || flags.includes('a'))) {
            await this.writeFile(path, '');
        }

        const fd = this.fdCounter++;
        this.openFiles.set(fd, {
            path,
            flags,
            position: 0,
            node: this._resolvePath(path)
        });

        return fd;
    }

    /**
     * Read from file descriptor
     */
    async read(fd, size = null) {
        const file = this.openFiles.get(fd);
        if (!file) {
            throw new Error(`Invalid file descriptor: ${fd}`);
        }

        const content = file.node.content;
        const start = file.position;
        const end = size ? start + size : content.length;

        file.position = end;

        return content.slice(start, end);
    }

    /**
     * Write to file descriptor
     */
    async write(fd, data) {
        const file = this.openFiles.get(fd);
        if (!file) {
            throw new Error(`Invalid file descriptor: ${fd}`);
        }

        if (!file.flags.includes('w') && !file.flags.includes('a')) {
            throw new Error('File not opened for writing');
        }

        const node = file.node;

        if (file.flags.includes('a')) {
            node.content += data;
        } else {
            node.content = node.content.slice(0, file.position) + data +
                          node.content.slice(file.position + data.length);
        }

        file.position += data.length;
        node.size = node.content.length;
        node.modifiedAt = Date.now();

        await this._persistFile(file.path, node);
    }

    /**
     * Close file descriptor
     */
    async close(fd) {
        if (!this.openFiles.has(fd)) {
            throw new Error(`Invalid file descriptor: ${fd}`);
        }
        this.openFiles.delete(fd);
    }

    /**
     * Watch directory for changes
     */
    watch(path, callback) {
        if (!this.watchers.has(path)) {
            this.watchers.set(path, []);
        }
        this.watchers.get(path).push(callback);

        // Return unwatch function
        return () => {
            const callbacks = this.watchers.get(path);
            const index = callbacks.indexOf(callback);
            if (index > -1) {
                callbacks.splice(index, 1);
            }
        };
    }

    /**
     * Notify watchers of changes
     */
    _notifyWatchers(path, eventType, filename) {
        const callbacks = this.watchers.get(path);
        if (callbacks) {
            for (const callback of callbacks) {
                callback(eventType, filename);
            }
        }
    }

    /**
     * Get filesystem tree
     */
    getTree(path = '/', depth = Infinity) {
        const node = this._resolvePath(path);
        if (!node) return null;

        const buildTree = (n, currentDepth) => {
            const result = {
                name: n.name,
                type: n.type,
                path: n.getPath(),
                size: n.size
            };

            if (n.type === FileType.DIRECTORY && currentDepth < depth) {
                result.children = [];
                for (const [name, child] of n.children) {
                    result.children.push(buildTree(child, currentDepth + 1));
                }
            }

            return result;
        };

        return buildTree(node, 0);
    }
}
