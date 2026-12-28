#pragma once
#include <string>

// Per-user install: a copy in %LOCALAPPDATA%\Programs\Docshift, Desktop and
// Start menu shortcuts, and an entry in Settings > Apps. No administrator rights.
bool RunningInstalledCopy();
bool Install(std::wstring& error);
bool StartInstalledCopy();

// Removes everything Install made and what the app stored. Never files the user downloaded.
void Uninstall();
