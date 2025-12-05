/**
 * Virtual File System
 * Implements a hierarchical file system with IndexedDB persistence
 */

class VirtualFileSystem {
    constructor() {
        // In-memory file system tree
        this.root = {
            type: 'directory',
            name: '/',
            children: new Map(),
            permissions: 0o755,
            owner: 'root',
            group: 'root',
            created: Date.now(),
            modified: Date.now(),
            accessed: Date.now()
        };

        // Open file table
        this.openFiles = new Map();
        this.nextFd = 3; // 0=stdin, 1=stdout, 2=stderr

        // Inode table
        this.inodes = new Map();
        this.nextInode = 1;

        // Mount points
        this.mounts = new Map();
        this.mounts.set('/', this.root);

        // Initialize persistence layer
        this.storage = null;
    }

    async init() {
        await this.initStorage();
    }

    async initStorage() {
        try {
            this.storage = new StorageBackend('browserOS_fs');
            await this.storage.init();
            await this.loadFromStorage();
        } catch (error) {
            console.error('Storage initialization failed:', error);
        }
    }

    async loadFromStorage() {
        try {
            const savedFs = await this.storage.get('filesystem');
            if (savedFs) {
                this.deserializeFileSystem(savedFs);
            }
        } catch (error) {
            console.log('No saved filesystem found, using defaults');
        }
    }

    async saveToStorage() {
        if (this.storage) {
            const serialized = this.serializeFileSystem();
            await this.storage.set('filesystem', serialized);
        }
    }

    /**
     * Resolve path to node
     */
    resolvePath(path) {
        if (!path || path === '/') {
            return { node: this.root, parent: null, name: '/' };
        }

        const parts = this.normalizePath(path).split('/').filter(p => p);
        let current = this.root;
        let parent = null;

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            parent = current;

            if (current.type !== 'directory') {
                return { error: 'ENOTDIR' };
            }

            if (!current.children.has(part)) {
                return { error: 'ENOENT', parent, name: part };
            }

            current = current.children.get(part);
        }

        return { node: current, parent, name: parts[parts.length - 1] };
    }

    normalizePath(path) {
        // Handle relative paths
        const parts = path.split('/');
        const normalized = [];

        for (const part of parts) {
            if (part === '..') {
                normalized.pop();
            } else if (part && part !== '.') {
                normalized.push(part);
            }
        }

        return '/' + normalized.join('/');
    }

    /**
     * Create a directory
     */
    async mkdir(path, mode = 0o755) {
        const resolved = this.resolvePath(path);

        if (resolved.node) {
            return { error: 'EEXIST' };
        }

        if (resolved.error && resolved.error !== 'ENOENT') {
            return { error: resolved.error };
        }

        const parent = resolved.parent || this.root;
        const name = resolved.name || path.split('/').pop();

        const newDir = {
            type: 'directory',
            name: name,
            children: new Map(),
            permissions: mode,
            owner: 'user',
            group: 'user',
            created: Date.now(),
            modified: Date.now(),
            accessed: Date.now(),
            inode: this.nextInode++
        };

        this.inodes.set(newDir.inode, newDir);
        parent.children.set(name, newDir);
        parent.modified = Date.now();

        await this.saveToStorage();

        return { success: true, path: path };
    }

    /**
     * Remove a directory
     */
    async rmdir(path) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        if (resolved.node.type !== 'directory') {
            return { error: 'ENOTDIR' };
        }

        if (resolved.node.children.size > 0) {
            return { error: 'ENOTEMPTY' };
        }

        this.inodes.delete(resolved.node.inode);
        resolved.parent.children.delete(resolved.name);
        resolved.parent.modified = Date.now();

        await this.saveToStorage();

        return { success: true };
    }

    /**
     * Create or write to a file
     */
    async writeFile(path, content, options = {}) {
        const resolved = this.resolvePath(path);

        if (resolved.node && resolved.node.type === 'directory') {
            return { error: 'EISDIR' };
        }

        let file;

        if (resolved.node) {
            // File exists, update content
            file = resolved.node;
            file.content = content;
            file.modified = Date.now();
            file.size = typeof content === 'string' ? content.length : content.byteLength;
        } else {
            // Create new file
            const parent = resolved.parent || this.root;
            const name = resolved.name || path.split('/').pop();

            file = {
                type: 'file',
                name: name,
                content: content,
                size: typeof content === 'string' ? content.length : content.byteLength,
                permissions: options.mode || 0o644,
                owner: options.owner || 'user',
                group: options.group || 'user',
                created: Date.now(),
                modified: Date.now(),
                accessed: Date.now(),
                inode: this.nextInode++
            };

            this.inodes.set(file.inode, file);
            parent.children.set(name, file);
            parent.modified = Date.now();
        }

        await this.saveToStorage();

        return { success: true, size: file.size };
    }

    /**
     * Read file content
     */
    async readFile(path) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        if (resolved.node.type === 'directory') {
            return { error: 'EISDIR' };
        }

        resolved.node.accessed = Date.now();

        return { content: resolved.node.content };
    }

    /**
     * Delete a file
     */
    async unlink(path) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        if (resolved.node.type === 'directory') {
            return { error: 'EISDIR' };
        }

        this.inodes.delete(resolved.node.inode);
        resolved.parent.children.delete(resolved.name);
        resolved.parent.modified = Date.now();

        await this.saveToStorage();

        return { success: true };
    }

    /**
     * Open a file and return file descriptor
     */
    open(path, flags = 'r', mode = 0o644) {
        const resolved = this.resolvePath(path);

        if (flags.includes('r') && resolved.error) {
            return { error: resolved.error };
        }

        let file = resolved.node;

        // Create file if opening for write and doesn't exist
        if (!file && (flags.includes('w') || flags.includes('a') || flags.includes('+'))) {
            const parent = resolved.parent || this.root;
            const name = resolved.name || path.split('/').pop();

            file = {
                type: 'file',
                name: name,
                content: '',
                size: 0,
                permissions: mode,
                owner: 'user',
                group: 'user',
                created: Date.now(),
                modified: Date.now(),
                accessed: Date.now(),
                inode: this.nextInode++
            };

            this.inodes.set(file.inode, file);
            parent.children.set(name, file);
        }

        if (!file) {
            return { error: 'ENOENT' };
        }

        if (file.type === 'directory') {
            return { error: 'EISDIR' };
        }

        // Truncate if 'w' flag
        if (flags.includes('w') && !flags.includes('+')) {
            file.content = '';
            file.size = 0;
            file.modified = Date.now();
        }

        const fd = this.nextFd++;

        this.openFiles.set(fd, {
            file: file,
            path: path,
            flags: flags,
            position: flags.includes('a') ? file.size : 0,
            opened: Date.now()
        });

        return { fd };
    }

    /**
     * Close file descriptor
     */
    close(fd) {
        if (!this.openFiles.has(fd)) {
            return { error: 'EBADF' };
        }

        this.openFiles.delete(fd);
        this.saveToStorage();

        return { success: true };
    }

    /**
     * Read from file descriptor
     */
    read(fd, size) {
        const handle = this.openFiles.get(fd);

        if (!handle) {
            return { error: 'EBADF' };
        }

        if (!handle.flags.includes('r') && !handle.flags.includes('+')) {
            return { error: 'EACCES' };
        }

        const content = handle.file.content;
        const start = handle.position;
        const end = Math.min(start + size, content.length);
        const data = content.slice(start, end);

        handle.position = end;
        handle.file.accessed = Date.now();

        return { data, bytesRead: data.length };
    }

    /**
     * Write to file descriptor
     */
    write(fd, data) {
        const handle = this.openFiles.get(fd);

        if (!handle) {
            return { error: 'EBADF' };
        }

        if (!handle.flags.includes('w') && !handle.flags.includes('a') && !handle.flags.includes('+')) {
            return { error: 'EACCES' };
        }

        const file = handle.file;
        const content = file.content || '';

        if (handle.flags.includes('a')) {
            // Append mode
            file.content = content + data;
            handle.position = file.content.length;
        } else {
            // Insert at current position
            const before = content.slice(0, handle.position);
            const after = content.slice(handle.position + data.length);
            file.content = before + data + after;
            handle.position += data.length;
        }

        file.size = file.content.length;
        file.modified = Date.now();

        return { bytesWritten: data.length };
    }

    /**
     * Seek within file
     */
    seek(fd, offset, whence = 'SET') {
        const handle = this.openFiles.get(fd);

        if (!handle) {
            return { error: 'EBADF' };
        }

        switch (whence) {
            case 'SET':
                handle.position = offset;
                break;
            case 'CUR':
                handle.position += offset;
                break;
            case 'END':
                handle.position = handle.file.size + offset;
                break;
            default:
                return { error: 'EINVAL' };
        }

        // Clamp position
        handle.position = Math.max(0, Math.min(handle.position, handle.file.size));

        return { position: handle.position };
    }

    /**
     * Get file/directory statistics
     */
    stat(path) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        const node = resolved.node;

        return {
            name: node.name,
            type: node.type,
            size: node.type === 'file' ? node.size : 0,
            permissions: node.permissions,
            owner: node.owner,
            group: node.group,
            created: node.created,
            modified: node.modified,
            accessed: node.accessed,
            inode: node.inode,
            isDirectory: node.type === 'directory',
            isFile: node.type === 'file'
        };
    }

    /**
     * List directory contents
     */
    readdir(path) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        if (resolved.node.type !== 'directory') {
            return { error: 'ENOTDIR' };
        }

        const entries = [];

        for (const [name, node] of resolved.node.children) {
            entries.push({
                name: name,
                type: node.type,
                size: node.type === 'file' ? node.size : 0,
                modified: node.modified
            });
        }

        resolved.node.accessed = Date.now();

        return { entries };
    }

    /**
     * Copy file or directory
     */
    async copy(src, dest) {
        const srcResolved = this.resolvePath(src);

        if (srcResolved.error) {
            return { error: srcResolved.error };
        }

        if (srcResolved.node.type === 'file') {
            return await this.writeFile(dest, srcResolved.node.content);
        }

        // Copy directory recursively
        await this.mkdir(dest);

        for (const [name, node] of srcResolved.node.children) {
            const srcChild = src + '/' + name;
            const destChild = dest + '/' + name;
            await this.copy(srcChild, destChild);
        }

        return { success: true };
    }

    /**
     * Move file or directory
     */
    async move(src, dest) {
        const result = await this.copy(src, dest);

        if (result.error) {
            return result;
        }

        const srcResolved = this.resolvePath(src);

        if (srcResolved.node.type === 'directory') {
            return await this.rmdirRecursive(src);
        }

        return await this.unlink(src);
    }

    async rmdirRecursive(path) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        if (resolved.node.type === 'file') {
            return await this.unlink(path);
        }

        for (const [name] of resolved.node.children) {
            await this.rmdirRecursive(path + '/' + name);
        }

        return await this.rmdir(path);
    }

    /**
     * Check if path exists
     */
    exists(path) {
        const resolved = this.resolvePath(path);
        return !resolved.error;
    }

    /**
     * Change permissions
     */
    async chmod(path, mode) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        resolved.node.permissions = mode;
        await this.saveToStorage();

        return { success: true };
    }

    /**
     * Change owner
     */
    async chown(path, owner, group) {
        const resolved = this.resolvePath(path);

        if (resolved.error) {
            return { error: resolved.error };
        }

        resolved.node.owner = owner;
        resolved.node.group = group;
        await this.saveToStorage();

        return { success: true };
    }

    /**
     * Serialize file system for storage
     */
    serializeFileSystem() {
        const serialize = (node) => {
            const obj = {
                type: node.type,
                name: node.name,
                permissions: node.permissions,
                owner: node.owner,
                group: node.group,
                created: node.created,
                modified: node.modified,
                accessed: node.accessed,
                inode: node.inode
            };

            if (node.type === 'file') {
                obj.content = node.content;
                obj.size = node.size;
            } else {
                obj.children = {};
                for (const [name, child] of node.children) {
                    obj.children[name] = serialize(child);
                }
            }

            return obj;
        };

        return JSON.stringify(serialize(this.root));
    }

    /**
     * Deserialize file system from storage
     */
    deserializeFileSystem(data) {
        const parsed = JSON.parse(data);

        const deserialize = (obj) => {
            const node = {
                type: obj.type,
                name: obj.name,
                permissions: obj.permissions,
                owner: obj.owner,
                group: obj.group,
                created: obj.created,
                modified: obj.modified,
                accessed: obj.accessed,
                inode: obj.inode
            };

            if (obj.type === 'file') {
                node.content = obj.content;
                node.size = obj.size;
            } else {
                node.children = new Map();
                for (const [name, child] of Object.entries(obj.children || {})) {
                    node.children.set(name, deserialize(child));
                }
            }

            this.inodes.set(node.inode, node);
            this.nextInode = Math.max(this.nextInode, node.inode + 1);

            return node;
        };

        this.root = deserialize(parsed);
        this.mounts.set('/', this.root);
    }
}

/**
 * IndexedDB Storage Backend
 */
class StorageBackend {
    constructor(dbName) {
        this.dbName = dbName;
        this.db = null;
        this.storeName = 'filesystem';
    }

    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, 1);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                resolve();
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                db.createObjectStore(this.storeName);
            };
        });
    }

    async get(key) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(this.storeName, 'readonly');
            const store = transaction.objectStore(this.storeName);
            const request = store.get(key);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result);
        });
    }

    async set(key, value) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(this.storeName, 'readwrite');
            const store = transaction.objectStore(this.storeName);
            const request = store.put(value, key);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve();
        });
    }

    async delete(key) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction(this.storeName, 'readwrite');
            const store = transaction.objectStore(this.storeName);
            const request = store.delete(key);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve();
        });
    }
}