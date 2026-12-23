package main

import (
	_ "embed"
	"encoding/json"
)

// A copy of the made-up data in lib/demo, because Go cannot read TypeScript.
// lib/demo/seed.test.ts fails when the two differ.
//
//go:embed demo.json
var demoFile []byte

type demo struct {
	Films   []film
	People  []person
	Reviews []review
}

// A film's ID is its short name in the demo ("orbit"). Its UUID is its id in the database.
// The UUIDs are written down in demo.json and never change. That is how a second run knows what is already there.
type film struct {
	UUID     string
	ID       string
	Title    string
	Director string
	Year     int
	Runtime  int
	Genre    string
	Synopsis string
	Accent   string
}

type person struct {
	UUID string
	Name string
}

// A review points at its film by the film's short name, and at its author by the person's name.
// The day and how the film was seen are the rest of the log the review belongs to. Only the day is always there.
type review struct {
	FilmID      string
	Author      string
	Rating      float64
	Text        string
	Spoilers    bool
	WatchedOn   string
	HowWatched  *string
	Cut         *string
	VersionNote *string
	Where       *string
	Rewatch     bool
}

func readDemo() (demo, error) {
	var data demo
	err := json.Unmarshal(demoFile, &data)
	return data, err
}
