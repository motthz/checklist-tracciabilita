package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func setup(t *testing.T, tag, digest string, status int) *updater {
	body := "programma nuovo"
	if digest == "" {
		digest = fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(body)))
	}
	var s *httptest.Server
	s = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/dl/x.exe" {
			fmt.Fprint(w, body)
			return
		}
		w.WriteHeader(status)
		fmt.Fprintf(w, `{"tag_name":%q,"assets":[{"name":"altro.txt"},{"name":%q,"browser_download_url":%q,"digest":%q,"size":%d}]}`, tag, assetName, s.URL+"/dl/x.exe", digest, len(body))
	}))
	t.Cleanup(s.Close)
	exe := filepath.Join(t.TempDir(), "app.exe")
	os.WriteFile(exe, []byte("vecchio"), 0o755)
	return &updater{api: s.URL + "/latest", prefix: s.URL + "/dl/", exe: exe, cur: "1.8.0", client: s.Client(), off: func() bool { return false }}
}

func TestUpdate(t *testing.T) {
	for _, c := range []struct {
		name, tag, digest string
		status            int
		state, content    string
	}{
		{"nuova", "v1.10.0", "", 200, "ready", "programma nuovo"},
		{"uguale", "v1.8.0", "", 200, "latest", "vecchio"},
		{"precedente", "v1.7.9", "", 200, "latest", "vecchio"},
		{"nome non valido", "prova", "", 200, "latest", "vecchio"},
		{"impronta sbagliata", "v2.0.0", "sha256:00", 200, "error", "vecchio"},
		{"senza impronta", "v2.0.0", "nessuna", 200, "error", "vecchio"},
		{"nessuna release", "", "", 404, "latest", "vecchio"},
		{"GitHub non risponde", "", "", 500, "error", "vecchio"},
	} {
		t.Run(c.name, func(t *testing.T) {
			u := setup(t, c.tag, c.digest, c.status)
			u.check()
			b, _ := os.ReadFile(u.exe)
			if u.status().State != c.state || string(b) != c.content {
				t.Fatalf("stato %q, contenuto %q", u.status().State, b)
			}
			if _, err := os.Stat(u.exe + ".new"); err == nil {
				t.Fatal("file temporaneo rimasto")
			}
		})
	}
	u := setup(t, "v2.0.0", "", 200)
	u.prefix = "https://altro/"
	if u.check(); u.status().State != "error" {
		t.Fatal("indirizzo estraneo accettato")
	}
	u = setup(t, "v2.0.0", "", 200)
	u.exe = filepath.Join(filepath.Dir(u.exe), "manca", "app.exe")
	if u.check(); u.status().State != "manual" {
		t.Fatal("cartella non scrivibile non segnalata")
	}
}
