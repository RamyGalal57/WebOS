class StorageDriver {
    constructor(kernel) {
        this.kernel = kernel;
    }

    async init() {
        console.log("Storage driver initialized");
    }
}
