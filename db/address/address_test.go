package address

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFind(t *testing.T) {
	folder := t.TempDir()
	withURL := filepath.Join(folder, "with")
	withoutURL := filepath.Join(folder, "without")
	noFile := filepath.Join(folder, "no-file")
	os.WriteFile(withURL, []byte("OTHER=1\nDATABASE_URL=postgres://from-file\n"), 0o600)
	os.WriteFile(withoutURL, []byte("OTHER=1\nDATABASE_URL=\n"), 0o600)

	notSet := "not set"
	cases := []struct{ name, environment, file, want string }{
		{"the environment wins", "postgres://from-env", withURL, "postgres://from-env"},
		{"the file is used when the environment has none", notSet, withURL, "postgres://from-file"},
		{"empty in the environment does not fall back to the file", "", withURL, ""},
		{"empty in the file", notSet, withoutURL, ""},
		{"no file", notSet, noFile, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			// Setenv also puts the old value back after the test.
			t.Setenv("DATABASE_URL", c.environment)
			if c.environment == notSet {
				os.Unsetenv("DATABASE_URL")
			}

			got, err := Find(c.file)
			if got != c.want {
				t.Errorf("got %q, want %q", got, c.want)
			}
			if c.want == "" && (err == nil || !strings.Contains(err.Error(), "DATABASE_URL is missing")) {
				t.Errorf("the error should say DATABASE_URL is missing, got: %v", err)
			}
		})
	}
}

func TestParseRefusesAPasswordInTheWrongPlace(t *testing.T) {
	const password = "hunter2secret"
	for name, url := range map[string]string{
		"a / in the password":          "postgres://someone:1/" + password + "@example.com/postgres",
		"an @ in the password":         "postgres://someone:1@" + password + "@example.com/postgres",
		"an @ and a , in the password": "postgres://someone:1@2," + password + "@example.com/postgres",
		"only the password":            password,
	} {
		_, err := Parse(url)
		if err == nil {
			t.Errorf("%s: this should be refused", name)
			continue
		}
		if strings.Contains(err.Error(), password) {
			t.Errorf("%s: the password was shown", name)
		}
	}
}

func TestReadEnvValue(t *testing.T) {
	cases := map[string]string{
		"DATABASE_URL=postgres://a?b=c":        "postgres://a?b=c",
		"DATABASE_URL = \"postgres://a\"\r\n":  "postgres://a",
		"DATABASE_URL='postgres://a' # mine":   "postgres://a",
		"DATABASE_URL=one\nDATABASE_URL=two\n": "two",
		"DATABASE_URL= # not yet":              "",
		"# DATABASE_URL=postgres://a":          "",
		"MY_DATABASE_URL=postgres://a":         "",
	}
	for text, want := range cases {
		if got := readEnvValue(text, "DATABASE_URL"); got != want {
			t.Errorf("%q: got %q, want %q", text, got, want)
		}
	}
}
