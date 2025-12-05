class DriverManager {
    constructor(kernel) {
        this.kernel = kernel;
        this.drivers = new Map();
    }

    async register(driver) {
        this.drivers.set(driver.name, driver);
        await driver.initialize(this.kernel);
    }
}
