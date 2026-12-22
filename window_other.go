//go:build !windows

package main

import "fmt"

// Solo per lo sviluppo: su Linux e macOS si apre l'indirizzo stampato.
func alreadyRunning() bool { return false }
func showError(msg string) { fmt.Println(msg) }
func openWindow(url string, a *alive) {
	fmt.Println(url)
	a.waitClosed()
}
