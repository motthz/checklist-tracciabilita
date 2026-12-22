//go:build windows

// Package webviewloader sostituisce quello originale di jchv/go-webview2, che caricava
// WebView2Loader.dll direttamente dalla memoria. Qui la DLL non serve: si apre dal disco,
// nel modo normale, il runtime WebView2 firmato da Microsoft già presente in Windows.
package webviewloader

import (
	"syscall"
	"unsafe"

	loader "github.com/wailsapp/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// GetInstalledVersion restituisce la versione del runtime, vuota se non è installato.
func GetInstalledVersion() (string, error) {
	return loader.GetAvailableCoreWebView2BrowserVersionString("")
}

// comHandler inoltra la risposta all'oggetto COM creato dal pacchetto edge.
type comHandler struct{ vtbl *[4]uintptr }

func (h *comHandler) EnvironmentCompleted(code loader.HRESULT, env *loader.ICoreWebView2Environment) loader.HRESULT {
	r, _, _ := syscall.SyscallN(h.vtbl[3], uintptr(unsafe.Pointer(h)), uintptr(code), uintptr(unsafe.Pointer(env)))
	return loader.HRESULT(r)
}

// CreateCoreWebView2EnvironmentWithOptions mantiene la firma usata dal pacchetto edge.
func CreateCoreWebView2EnvironmentWithOptions(browserExecutableFolder, userDataFolder *uint16, _ uintptr, handler unsafe.Pointer) (uintptr, error) {
	err := loader.CreateCoreWebView2EnvironmentWithOptions((*comHandler)(handler),
		loader.WithBrowserExecutableFolder(windows.UTF16PtrToString(browserExecutableFolder)),
		loader.WithUserDataFolder(windows.UTF16PtrToString(userDataFolder)))
	if err != nil {
		return uintptr(windows.E_FAIL), err
	}
	return 0, nil
}
