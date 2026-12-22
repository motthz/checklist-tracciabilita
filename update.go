package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// version viene impostata in fase di compilazione dal nome della release (vedi build.sh).
var version = "dev"

const (
	repoURL   = "https://github.com/motthz/checklist-tracciabilita"
	assetName = "ChecklistTracciabilita.exe"
	maxAsset  = 200 << 20
)

// updater scarica le nuove release da GitHub e sostituisce l'exe: la nuova versione parte alla riapertura.
type updater struct {
	api    string // indirizzo dell'ultima release
	prefix string // da qui, e solo da qui, si scaricano i file
	exe    string
	cur    string
	off    func() bool // aggiornamenti disattivati nelle Impostazioni
	client *http.Client

	run sync.Mutex // un controllo alla volta
	mu  sync.Mutex
	st  updateState
}

type updateState struct {
	State   string `json:"state"` // "", latest, ready, manual, error
	Version string `json:"version"`
	URL     string `json:"url"`
	Current string `json:"current"`
}

type release struct {
	Tag    string `json:"tag_name"`
	Assets []struct {
		Name   string `json:"name"`
		URL    string `json:"browser_download_url"`
		Digest string `json:"digest"`
		Size   int64  `json:"size"`
	} `json:"assets"`
}

func newUpdater(dir string) *updater {
	exe, err := os.Executable()
	if err != nil {
		exe = ""
	}
	return &updater{
		api:    strings.Replace(repoURL, "https://github.com/", "https://api.github.com/repos/", 1) + "/releases/latest",
		prefix: repoURL + "/releases/download/", exe: exe, cur: version,
		client: &http.Client{Timeout: 10 * time.Minute},
		off: func() bool {
			var s struct {
				Update *bool `json:"update"`
			}
			b, err := os.ReadFile(filepath.Join(dir, "settings", "app.json"))
			return err == nil && json.Unmarshal(b, &s) == nil && s.Update != nil && !*s.Update
		},
	}
}

func (u *updater) status() updateState {
	u.mu.Lock()
	defer u.mu.Unlock()
	s := u.st
	s.Current = u.cur
	return s
}

func (u *updater) set(state, v string) {
	u.mu.Lock()
	u.st = updateState{State: state, Version: v, URL: repoURL + "/releases/latest"}
	u.mu.Unlock()
}

// loop controlla all'avvio e poi ogni sei ore.
func (u *updater) loop() {
	if _, ok := parseVersion(u.cur); !ok || u.exe == "" {
		return
	}
	os.Remove(u.exe + ".old") // versione precedente, sostituita all'ultimo aggiornamento
	for {
		if !u.off() {
			u.check()
		}
		time.Sleep(6 * time.Hour)
	}
}

func (u *updater) check() {
	u.run.Lock()
	defer u.run.Unlock()
	if u.status().State == "ready" {
		return // già sostituito: parte alla riapertura
	}
	v, err := u.fetch()
	switch {
	case errors.Is(err, errReplace):
		u.set("manual", v) // cartella protetta: si scarica a mano
	case err != nil:
		u.set("error", v)
	case v == "":
		u.set("latest", u.cur)
	default:
		u.set("ready", v)
	}
}

var errReplace = errors.New("non posso sostituire il programma")

// fetch restituisce la versione installata, vuota se non c'è niente di nuovo.
func (u *updater) fetch() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var r release
	res, err := u.get(ctx, u.api)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return "", nil // ancora nessuna release
	}
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("risposta %d", res.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&r); err != nil {
		return "", err
	}
	if !newer(r.Tag, u.cur) {
		return "", nil
	}
	v := strings.TrimPrefix(r.Tag, "v")
	for _, a := range r.Assets {
		if a.Name != assetName {
			continue
		}
		sum, ok := strings.CutPrefix(a.Digest, "sha256:")
		if !ok || a.Size <= 0 || a.Size > maxAsset || !strings.HasPrefix(a.URL, u.prefix) {
			return v, errors.New("file della release non valido")
		}
		return v, u.install(a.URL, sum, a.Size)
	}
	return "", nil // l'exe della release non è ancora pronto: si riprova più tardi
}

func (u *updater) get(ctx context.Context, url string) (*http.Response, error) {
	q, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	q.Header.Set("User-Agent", "ChecklistTracciabilita")
	return u.client.Do(q)
}

// install scarica accanto all'exe, controlla l'impronta e solo allora scambia i file.
func (u *updater) install(url, sum string, size int64) error {
	next, old := u.exe+".new", u.exe+".old"
	f, err := os.OpenFile(next, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return errReplace
	}
	defer os.Remove(next)
	err = func() error {
		defer f.Close()
		res, err := u.get(context.Background(), url)
		if err != nil {
			return err
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			return fmt.Errorf("risposta %d", res.StatusCode)
		}
		h := sha256.New()
		n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(res.Body, size+1))
		if err != nil {
			return err
		}
		if n != size || !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), sum) {
			return errors.New("il file scaricato non corrisponde")
		}
		return f.Sync()
	}()
	if err != nil {
		return err
	}
	// Windows permette di rinominare un programma aperto, non di sovrascriverlo.
	os.Remove(old)
	if err := os.Rename(u.exe, old); err != nil {
		return errReplace
	}
	if err := os.Rename(next, u.exe); err != nil {
		os.Rename(old, u.exe)
		return errReplace
	}
	return nil
}

func parseVersion(s string) (v [3]int, ok bool) {
	p := strings.Split(strings.TrimPrefix(s, "v"), ".")
	if len(p) != 3 {
		return v, false
	}
	for i, x := range p {
		n, err := strconv.Atoi(x)
		if err != nil || n < 0 {
			return v, false
		}
		v[i] = n
	}
	return v, true
}

func newer(a, b string) bool {
	x, ok1 := parseVersion(a)
	y, ok2 := parseVersion(b)
	if !ok1 || !ok2 {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}
