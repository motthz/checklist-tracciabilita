// Checklist Tracciabilità: programma locale per Windows.
// Un piccolo server su 127.0.0.1 serve l'interfaccia incorporata e salva i dati su disco.
package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const appTitle = "Checklist Tracciabilità"

//go:embed web
var webFS embed.FS

var (
	kinds = map[string]bool{"settings": true, "checklists": true, "configs": true}
	idRe  = regexp.MustCompile(`^[a-z0-9]{1,40}$`)
)

type store struct {
	dir string
	mu  sync.Mutex
}

func (s *store) path(kind, id string) string { return filepath.Join(s.dir, kind, id+".json") }

// put scrive su un file temporaneo e poi lo rinomina: un'interruzione non rovina il documento esistente.
func (s *store) put(kind, id string, body []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	dst := s.path(kind, id)
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(dst), "tmp-*")
	if err != nil {
		return err
	}
	_, err = f.Write(body)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(f.Name(), dst)
	}
	if err != nil {
		os.Remove(f.Name())
	}
	return err
}

// del sposta nel cestino interno, così un errore resta recuperabile.
func (s *store) del(kind, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	bin := filepath.Join(s.dir, "cestino")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		return err
	}
	name := kind + "-" + id + "-" + time.Now().Format("20060102-150405") + ".json"
	err := os.Rename(s.path(kind, id), filepath.Join(bin, name))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

func (s *store) all() (map[string]any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := map[string]any{"dir": s.dir, "version": version}
	bad := []string{}
	for k := range kinds {
		list := []json.RawMessage{}
		files, err := filepath.Glob(filepath.Join(s.dir, k, "*.json"))
		if err != nil {
			return nil, err
		}
		for _, f := range files {
			b, err := os.ReadFile(f)
			if err != nil {
				return nil, err
			}
			if !json.Valid(b) {
				bad = append(bad, filepath.Join(k, filepath.Base(f)))
				continue
			}
			list = append(list, b)
		}
		out[k] = list
	}
	out["unreadable"] = bad
	return out, nil
}

// alive conta le finestre collegate: serve a chiudere il programma quando si usa il browser.
type alive struct {
	mu   sync.Mutex
	n    int
	last time.Time
}

func (a *alive) add(d int) {
	a.mu.Lock()
	a.n += d
	a.last = time.Now()
	a.mu.Unlock()
}

func (a *alive) waitClosed() {
	start := time.Now()
	for {
		time.Sleep(time.Second)
		a.mu.Lock()
		n, last := a.n, a.last
		a.mu.Unlock()
		if n == 0 && ((last.IsZero() && time.Since(start) > 90*time.Second) || (!last.IsZero() && time.Since(last) > 8*time.Second)) {
			return
		}
	}
}

func handler(s *store, a *alive, u *updater, token, host string) http.Handler {
	static, _ := fs.Sub(webFS, "web")
	files := http.FileServer(http.FS(static))
	fail := func(w http.ResponseWriter, err error) { http.Error(w, err.Error(), http.StatusInternalServerError) }
	mux := http.NewServeMux()
	mux.Handle("GET /", files)
	mux.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
		v, err := s.all()
		if err != nil {
			fail(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(v)
	})
	mux.HandleFunc("GET /api/update", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(u.status())
	})
	mux.HandleFunc("POST /api/update", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := parseVersion(u.cur); ok {
			u.check()
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(u.status())
	})
	mux.HandleFunc("GET /api/alive", func(w http.ResponseWriter, r *http.Request) {
		a.add(1)
		defer a.add(-1)
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, ": ok\n\n")
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	})
	doc := func(w http.ResponseWriter, r *http.Request) {
		kind, id := r.PathValue("kind"), r.PathValue("id")
		if !kinds[kind] || !idRe.MatchString(id) {
			http.Error(w, "richiesta non valida", http.StatusBadRequest)
			return
		}
		if r.Method == http.MethodDelete {
			if err := s.del(kind, id); err != nil {
				fail(w, err)
			}
			return
		}
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 20<<20))
		if err != nil || !json.Valid(b) {
			http.Error(w, "dati non validi", http.StatusBadRequest)
			return
		}
		if err := s.put(kind, id, b); err != nil {
			fail(w, err)
		}
	}
	mux.HandleFunc("PUT /api/doc/{kind}/{id}", doc)
	mux.HandleFunc("DELETE /api/doc/{kind}/{id}", doc)

	// Altri programmi o siti aperti nel browser non devono poter leggere i dati.
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Host != host {
			http.Error(w, "vietato", http.StatusForbidden)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") && r.Header.Get("X-Token") != token && r.URL.Query().Get("t") != token {
			http.Error(w, "vietato", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// dataDir: una cartella "dati" accanto al programma lo rende portatile (per esempio su chiavetta).
func dataDir() (string, error) {
	if d := os.Getenv("CHECKLIST_DATI"); d != "" {
		return d, nil
	}
	if exe, err := os.Executable(); err == nil {
		d := filepath.Join(filepath.Dir(exe), "dati")
		if st, err := os.Stat(d); err == nil && st.IsDir() {
			return d, nil
		}
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "ChecklistTracciabilita"), nil
}

func main() {
	if alreadyRunning() {
		return
	}
	if err := run(); err != nil {
		showError(err.Error())
		os.Exit(1)
	}
}

func run() error {
	dir, err := dataDir()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return err
	}
	token, host := hex.EncodeToString(raw), ln.Addr().String()
	a, u := &alive{}, newUpdater(dir)
	go u.loop()
	srv := &http.Server{Handler: handler(&store{dir: dir}, a, u, token, host), ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)

	openWindow("http://"+host+"/?t="+token, a)

	// Lascia finire gli ultimi salvataggi.
	time.Sleep(400 * time.Millisecond)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	srv.Shutdown(ctx)
	return nil
}
