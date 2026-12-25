package testdb

import (
	"archive/zip"
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// The download of Postgres failed on GitHub now and then, with "no version found matching 17.5.0". This test
// stands in for the place it is downloaded from: it says no twice, and then hands over the real Postgres, which
// start must still be asking for. No request leaves the machine once Postgres has been downloaded once.
func TestADownloadThatFailsIsTriedAgain(t *testing.T) {
	archive := downloadedArchive(t)

	var asked, refused atomic.Int32
	repository := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The library also asks for a checksum beside the file, and goes on without one.
		if !strings.HasSuffix(r.URL.Path, ".jar") {
			http.NotFound(w, r)
			return
		}
		if asked.Add(1) <= 2 {
			refused.Add(1)
			http.Error(w, "busy", http.StatusServiceUnavailable)
			return
		}
		w.Write(jarOf(t, archive))
	}))
	defer repository.Close()

	port, err := freePort()
	if err != nil {
		t.Fatal(err)
	}
	// A folder with no download in it, so this start has to ask the repository.
	kept := t.TempDir()
	postgres, err := start(config(t.TempDir(), port).BinaryRepositoryURL(repository.URL), kept, 4, time.Millisecond)
	if err != nil {
		t.Fatalf("Postgres did not start after a download that failed twice: %v", err)
	}
	if err := postgres.Stop(); err != nil {
		t.Fatal(err)
	}
	if refused.Load() != 2 || asked.Load() != 3 {
		t.Errorf("the repository was asked %d times and said no %d times, want 3 and 2", asked.Load(), refused.Load())
	}
	if !downloaded(kept) {
		t.Error("the download was not kept")
	}

	// With too few tries the failure is given, as the library worded it.
	asked.Store(0)
	if _, err := start(config(t.TempDir(), port).BinaryRepositoryURL(repository.URL), t.TempDir(), 2, time.Millisecond); err == nil || !strings.Contains(err.Error(), "no version found matching") {
		t.Errorf("after two tries that both failed, got %v", err)
	}
}

// downloadedArchive gives the real Postgres archive, from where every run keeps it. It is downloaded if this is
// the first run on the machine.
func downloadedArchive(t *testing.T) []byte {
	t.Helper()
	home, err := os.UserHomeDir()
	if err != nil {
		t.Fatal(err)
	}
	kept := filepath.Join(home, ".embedded-postgres-go")
	if !downloaded(kept) {
		port, err := freePort()
		if err != nil {
			t.Fatal(err)
		}
		postgres, err := start(config(t.TempDir(), port), kept, downloadTries, downloadWait)
		if err != nil {
			t.Fatal(err)
		}
		if err := postgres.Stop(); err != nil {
			t.Fatal(err)
		}
	}
	found, _ := filepath.Glob(filepath.Join(kept, "embedded-postgres-binaries-*-"+string(postgresVersion)+".txz"))
	archive, err := os.ReadFile(found[0])
	if err != nil {
		t.Fatal(err)
	}
	return archive
}

// jarOf wraps the archive the way the repository does: a zip with the one .txz file in it.
func jarOf(t *testing.T, archive []byte) []byte {
	t.Helper()
	var jar bytes.Buffer
	zipped := zip.NewWriter(&jar)
	file, err := zipped.Create("postgres.txz")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write(archive); err != nil {
		t.Fatal(err)
	}
	if err := zipped.Close(); err != nil {
		t.Fatal(err)
	}
	return jar.Bytes()
}
