// BrowserApp.cpp
#include "Process.hpp"
#include <emscripten/emscripten.h>
#include <emscripten/html5.h>

class BrowserApp : public Process {
private:
    int windowX, windowY, width, height;
    std::string currentUrl;
    std::string iframeID;

public:
    BrowserApp(int id) : Process(id, "NetSurf_Lite"), width(800), height(600) {
        iframeID = "os_browser_" + std::to_string(id);
    }

    void OnStart() override {
        // Create an IFrame in the DOM via JavaScript injection
        EM_ASM({
            var id = UTF8ToString($0);
            var iframe = document.createElement('iframe');
            iframe.id = id;
            iframe.src = "https://example.com";
            iframe.style.position = "absolute";
            iframe.style.border = "none";
            // zIndex is now controlled by the parent container
            document.getElementById('iframe_container').appendChild(iframe);
        }, iframeID.c_str());

        currentUrl = "https://google.com";
    }

    void OnUpdate() override {
        // Logic to update position if the user moves the OS window
        // For simulation, let's assume the window is at (100, 100)
        windowX = 100;
        windowY = 100;

        // Update IFrame CSS to match OS Window coordinates
        EM_ASM({
            var id = UTF8ToString($0);
            var x = $1;
            var y = $2;
            var w = $3;
            var h = $4;
            var iframe = document.getElementById(id);
            if (iframe) {
                iframe.style.left = x + 'px';
                iframe.style.top = y + 'px';
                iframe.style.width = w + 'px';
                iframe.style.height = h + 'px';
            }
        }, iframeID.c_str(), windowX, windowY, width, height);
    }

    void OnRender() override {
        // Render the window frame/chrome (title bar, close button) using your Graphics engine (e.g., ImGui or SDL)
        // The content area is transparent so the IFrame shows through
        // Graphics::DrawRect(windowX, windowY, width, height, Color::Grey);
        // Graphics::DrawText("Web Browser", windowX, windowY - 20);
    }

    void OnStop() override {
        // Cleanup DOM
        EM_ASM({
            var id = UTF8ToString($0);
            var iframe = document.getElementById(id);
            if (iframe) iframe.remove();
        }, iframeID.c_str());
    }
};
