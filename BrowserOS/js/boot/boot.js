// Boot script for BrowserOS
window.addEventListener('DOMContentLoaded', () => {
    console.log('Booting BrowserOS...');
    window.kernel.boot().then(success => {
        if (success) {
            console.log('BrowserOS booted successfully.');
        } else {
            console.error('BrowserOS failed to boot.');
        }
    });
});
