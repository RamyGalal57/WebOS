// Process.hpp
#pragma once
#include <string>

enum class ProcessState { RUNNING, SUSPENDED, KILLED };

class Process {
public:
    int pid;
    std::string name;
    ProcessState state;

    Process(int id, std::string n) : pid(id), name(n), state(ProcessState::RUNNING) {}
    virtual ~Process() {}

    virtual void OnStart() = 0;
    virtual void OnUpdate() = 0; // Called every frame
    virtual void OnRender() = 0; // Draw UI to buffer
    virtual void OnStop() = 0;
};
