package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

var (
	user32        = windows.NewLazySystemDLL("user32.dll")
	findWindow    = user32.NewProc("FindWindowW")
	showWindow    = user32.NewProc("ShowWindow")
	isIconic      = user32.NewProc("IsIconic")
	setForeground = user32.NewProc("SetForegroundWindow")
)

// alreadyRunning evita due copie aperte sugli stessi dati e porta in primo piano la prima.
func alreadyRunning() bool {
	name, _ := windows.UTF16PtrFromString(`Local\ChecklistTracciabilita`)
	_, err := windows.CreateMutex(nil, false, name)
	if err != windows.ERROR_ALREADY_EXISTS {
		return false
	}
	title, _ := windows.UTF16PtrFromString(appTitle)
	if h, _, _ := findWindow.Call(0, uintptr(unsafe.Pointer(title))); h != 0 {
		if min, _, _ := isIconic.Call(h); min != 0 {
			showWindow.Call(h, 9) // SW_RESTORE
		}
		setForeground.Call(h)
	} else {
		showError("Il programma è già aperto.")
	}
	return true
}

func showError(msg string) {
	t, _ := windows.UTF16PtrFromString(appTitle)
	m, _ := windows.UTF16PtrFromString(msg)
	windows.MessageBox(0, m, t, windows.MB_ICONWARNING)
}

func openWindow(url string, a *alive) {
	if v, err := webviewloader.GetInstalledVersion(); err == nil && v != "" {
		cache := filepath.Join(os.Getenv("LOCALAPPDATA"), "ChecklistTracciabilita", "WebView2")
		w := webview2.NewWithOptions(webview2.WebViewOptions{
			DataPath: cache, AutoFocus: true,
			WindowOptions: webview2.WindowOptions{Title: appTitle, Width: 1280, Height: 860, Center: true, IconId: 1},
		})
		if w != nil {
			w.SetSize(720, 520, webview2.HintMin)
			w.Navigate(url)
			w.Run()
			return
		}
	}
	// Senza WebView2 si usa Edge in finestra dedicata, altrimenti il browser predefinito.
	for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles")} {
		edge := filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe")
		if _, err := os.Stat(edge); err == nil && exec.Command(edge, "--app="+url).Start() == nil {
			a.waitClosed()
			return
		}
	}
	u, _ := windows.UTF16PtrFromString(url)
	if err := windows.ShellExecute(0, nil, u, nil, nil, windows.SW_SHOWNORMAL); err != nil {
		showError("Non riesco ad aprire la finestra del programma: " + err.Error())
		return
	}
	a.waitClosed()
}
