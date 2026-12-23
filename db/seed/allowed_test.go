package main

import (
	"os"
	"strings"
	"testing"

	"github.com/THEpranavsomalraju/halation/db/address"
)

// A made-up project, standing in for halation-prod and every other project that is not halation-dev.
const otherProject = "abcdefghijklmnopqrst"

const (
	devHost   = "db." + devProject + ".supabase.co"
	otherHost = "db." + otherProject + ".supabase.co"
	pooler    = "aws-0-us-east-1.pooler.supabase.com"
	devUser   = "postgres." + devProject
	otherUser = "postgres." + otherProject
)

func TestAllowedDatabases(t *testing.T) {
	addresses := []string{
		"postgres://postgres:secret@localhost:54322/postgres",
		"postgres://postgres:secret@127.0.0.1:5432/postgres?sslmode=disable",
		"postgres://postgres:secret@[::1]:5432/postgres",
		"postgresql://postgres:secret@" + devHost + ":5432/postgres",
		"postgresql://" + devUser + ":secret@" + pooler + ":5432/postgres",
	}
	for _, url := range addresses {
		config, err := address.Parse(url)
		if err != nil {
			t.Fatalf("%s: %v", url, err)
		}
		if err := checkAllowed(config); err != nil {
			t.Errorf("%s should be allowed, got: %v", url, err)
		}
	}
}

func TestRefusedDatabases(t *testing.T) {
	addresses := map[string]string{
		"another project":                        "postgres://postgres:secret@" + otherHost + "/postgres",
		"another project on the pooler":          "postgres://" + otherUser + ":secret@" + pooler + "/postgres",
		"the pooler without a project":           "postgres://postgres:secret@" + pooler + "/postgres",
		"an unknown host":                        "postgres://postgres:secret@example.com/postgres",
		"the pooler's user on an unknown host":   "postgres://" + devUser + ":secret@example.com/postgres",
		"a host that starts like the right one":  "postgres://postgres:secret@" + devHost + ".example.com/postgres",
		"a host that ends like the right one":    "postgres://postgres:secret@not-" + devHost + "/postgres",
		"a host that starts like this computer":  "postgres://postgres:secret@localhost.example.com/postgres",
		"a host that ends like the pooler":       "postgres://" + devUser + ":secret@evilpooler.supabase.com/postgres",
		"a user that starts like the right one":  "postgres://" + devUser + "x:secret@" + pooler + "/postgres",
		"the project in the password":            "postgres://postgres:" + devProject + "@" + otherHost + "/postgres",
		"the project in the database name":       "postgres://postgres:secret@" + otherHost + "/" + devHost,
		"the project after a #":                  "postgres://postgres:secret@" + otherHost + "/postgres#@" + devHost,
		"localhost as the user":                  "postgres://localhost:secret@" + otherHost + "/postgres",
		"a second host":                          "postgres://postgres:secret@" + devHost + "," + otherHost + "/postgres",
		"a second host after this computer":      "postgres://postgres:secret@localhost:1," + otherHost + ":5432/postgres",
		"another host in the options":            "postgres://postgres:secret@localhost/postgres?host=" + otherHost,
		"another user in the options":            "postgres://" + devUser + ":secret@" + pooler + "/postgres?user=" + otherUser,
		"another project in the pooler's option": "postgres://" + devUser + ":secret@" + pooler + "/postgres?options=reference%3D" + otherProject,
		"not an address":                         "halation-dev",
	}
	for name, url := range addresses {
		t.Run(name, func(t *testing.T) {
			var out strings.Builder
			err := seed(t.Context(), url, &out)
			if err == nil {
				t.Fatal("this should be refused")
			}
			// The program names the database right before it connects, so no output means it never tried.
			if out.Len() > 0 {
				t.Errorf("this should be refused before connecting, got: %s%v", &out, err)
			}
			if strings.Contains(err.Error(), "secret") {
				t.Errorf("the password was shown: %v", err)
			}
		})
	}
}

// PGOPTIONS does the same as "options" in the address, from outside it.
func TestOptionsFromTheEnvironmentAreRefused(t *testing.T) {
	t.Setenv("PGOPTIONS", "reference="+otherProject)
	config, err := address.Parse("postgres://" + devUser + ":secret@" + pooler + "/postgres")
	if err != nil {
		t.Fatal(err)
	}
	if err := checkAllowed(config); err == nil {
		t.Error("this should be refused")
	}
}

func TestDevProjectIsTheOneInTheExampleFile(t *testing.T) {
	text, err := os.ReadFile("../../.env.example")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(text), "\nNEXT_PUBLIC_SUPABASE_URL=https://"+devProject+".supabase.co\n") {
		t.Error("devProject in allowed.go is not the project in .env.example. Change it only if the team moved to another development project")
	}
}
