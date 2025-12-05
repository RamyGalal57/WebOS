// Kernel.cpp
#include <vector>
#include "BrowserApp.cpp"

std::vector<Process*> processList;

void main_loop() {
    // 1. Clear Screen
    // 2. Handle Inputs

    // 3. Update & Render Processes
    for (auto proc : processList) {
        if (proc->state == ProcessState::RUNNING) {
            proc->OnUpdate();
            proc->OnRender();
        }
    }

    // 4. Swap Buffers
}

int main() {
    // Initialize Hardware (SDL/OpenGL)

    // Boot the Browser Component
    processList.push_back(new BrowserApp(1));
    processList.back()->OnStart();

    // Start the browser main loop
    emscripten_set_main_loop(main_loop, 0, 1);

    return 0;
}
