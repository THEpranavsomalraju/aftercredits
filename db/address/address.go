// Package address finds and reads DATABASE_URL, the address of the database to change.
// The address holds the password, so nothing here ever puts the address itself in a message.
package address

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const connectTimeout = 15 * time.Second

// Find gives DATABASE_URL from the environment, or from the env file when the environment does not set it.
// Setting it to nothing counts as setting it, so the env file is not used by surprise.
func Find(envFile string) (string, error) {
	url, isSet := os.LookupEnv("DATABASE_URL")
	if !isSet {
		text, err := os.ReadFile(envFile)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		url = readEnvValue(string(text), "DATABASE_URL")
	}
	if strings.TrimSpace(url) == "" {
		return "", errors.New("DATABASE_URL is missing. Add it to .env.local in the repo root. .env.example says where to find it")
	}
	return url, nil
}

// readEnvValue finds one value in the text of an env file: NAME=value, with or without quotes.
// The last line with the name wins, as it does in Next.js. It gives "" when there is none.
func readEnvValue(text, name string) string {
	value := ""
	for line := range strings.Lines(text) {
		key, rest, _ := strings.Cut(line, "=")
		if strings.TrimSpace(key) != name {
			continue
		}
		value = ""
		// A database address has no spaces in it, so anything after one is a comment.
		if words := strings.Fields(rest); len(words) > 0 && !strings.HasPrefix(words[0], "#") {
			value = strings.Trim(words[0], `"'`)
		}
	}
	return value
}

// Parse reads the address into its parts: the host, the user, the database and so on.
func Parse(url string) (*pgx.ConnConfig, error) {
	config, err := pgx.ParseConfig(url)
	if err != nil || splitInTheWrongPlace(config) {
		// The error itself is left out, because it can repeat parts of the address, and the address holds the password.
		return nil, errors.New("DATABASE_URL is not a Postgres address. Special characters in the password must be percent-encoded, such as %23 for #")
	}
	config.ConnectTimeout = connectTimeout
	return config, nil
}

// splitInTheWrongPlace notices a "/" or "@" in the password that was not percent-encoded.
// The end of the password then lands in the database name or in a host, where it would be shown.
// Neither of those ever has an "@" in it.
func splitInTheWrongPlace(config *pgx.ConnConfig) bool {
	if strings.Contains(config.Database, "@") || strings.Contains(config.Host, "@") {
		return true
	}
	for _, other := range config.Fallbacks {
		if strings.Contains(other.Host, "@") {
			return true
		}
	}
	return false
}

// Describe says which database an address leads to, without the password.
// The user is part of it because Supabase's pooler has one host for many projects, and only the user names the project.
func Describe(config *pgx.ConnConfig) string {
	return fmt.Sprintf("%s on %s, as %s", config.Database, config.Host, config.User)
}
