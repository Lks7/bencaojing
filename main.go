// 本草典 — a desktop herb reference built with MyGo (github.com/egoist/mygo).
//
// The catalog is served to the page through a bound Go service, so the same
// window works offline and the data lives in one Go binary. Herb content comes
// from 本草典开放数据 v1 by Bencaodian Editorial / 本草典编辑部, CC BY-SA 4.0:
// https://bencaodian.org/zh/about/data/ — converted by scripts/build_herbs.py.
package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"log"
	"sort"

	"github.com/egoist/mygo"
)

//go:embed src/data/herbs.json
var herbData []byte

// HerbProcessing describes one processed form of an herb.
type HerbProcessing struct {
	Name   string `json:"name"`
	Method string `json:"method"`
	Effect string `json:"effect"`
}

// Herb is the full record of one medicinal herb.
type Herb struct {
	Key              string           `json:"key"`
	Name             string           `json:"name"`
	Pinyin           string           `json:"pinyin"`
	English          string           `json:"english"`
	Latin            string           `json:"latin"`
	Category         string           `json:"category"`
	Nature           string           `json:"nature"`
	NatureGroup      string           `json:"natureGroup"`
	Flavors          []string         `json:"flavors"`
	Meridians        []string         `json:"meridians"`
	Actions          []string         `json:"actions"`
	Indications      []string         `json:"indications"`
	Dosage           string           `json:"dosage"`
	DosageNote       string           `json:"dosageNote"`
	Contraindication string           `json:"contraindications"`
	Safety           string           `json:"safety"`
	Pregnancy        string           `json:"pregnancy"`
	Description      string           `json:"description"`
	Processing       []HerbProcessing `json:"processing"`
	Classic          string           `json:"classic"`
	ClassicSource    string           `json:"classicSource"`
	Pharmacology     string           `json:"pharmacology"`
	Constituents     []string         `json:"constituents"`
}

// HerbSummary is the compact record used by the catalog grid.
type HerbSummary struct {
	Key         string   `json:"key"`
	Name        string   `json:"name"`
	Pinyin      string   `json:"pinyin"`
	Category    string   `json:"category"`
	Nature      string   `json:"nature"`
	NatureGroup string   `json:"natureGroup"`
	Flavors     []string `json:"flavors"`
	Meridians   []string `json:"meridians"`
	Actions     []string `json:"actions"`
	Description string   `json:"description"`
}

// HerbCategory is one efficacy group and how many herbs it contains.
type HerbCategory struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// LibraryStats describes the whole catalog.
type LibraryStats struct {
	Total      int    `json:"total"`
	Categories int    `json:"categories"`
	Meridians  int    `json:"meridians"`
	Source     string `json:"source"`
}

// HerbLibrary serves the herb catalog to the page.
type HerbLibrary struct {
	herbs []Herb
	byKey map[string]Herb
}

func newHerbLibrary() (*HerbLibrary, error) {
	var herbs []Herb
	if err := json.Unmarshal(herbData, &herbs); err != nil {
		return nil, err
	}
	byKey := make(map[string]Herb, len(herbs))
	for _, h := range herbs {
		byKey[h.Key] = h
	}
	return &HerbLibrary{herbs: herbs, byKey: byKey}, nil
}

func summarize(h Herb) HerbSummary {
	actions := h.Actions
	if len(actions) > 3 {
		actions = actions[:3]
	}
	return HerbSummary{
		Key:         h.Key,
		Name:        h.Name,
		Pinyin:      h.Pinyin,
		Category:    h.Category,
		Nature:      h.Nature,
		NatureGroup: h.NatureGroup,
		Flavors:     h.Flavors,
		Meridians:   h.Meridians,
		Actions:     actions,
		Description: h.Description,
	}
}

// List returns every herb in the catalog, in category and pinyin order.
func (l *HerbLibrary) List() []HerbSummary {
	out := make([]HerbSummary, 0, len(l.herbs))
	for _, h := range l.herbs {
		out = append(out, summarize(h))
	}
	return out
}

// Detail returns the full record of one herb.
func (l *HerbLibrary) Detail(key string) (Herb, error) {
	h, ok := l.byKey[key]
	if !ok {
		return Herb{}, errors.New("unknown herb: " + key)
	}
	return h, nil
}

// Categories returns the efficacy groups, most populated first.
func (l *HerbLibrary) Categories() []HerbCategory {
	counts := make(map[string]int)
	for _, h := range l.herbs {
		counts[h.Category]++
	}
	out := make([]HerbCategory, 0, len(counts))
	for name, count := range counts {
		out = append(out, HerbCategory{Name: name, Count: count})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// Stats returns the catalog's headline numbers.
func (l *HerbLibrary) Stats() LibraryStats {
	meridians := make(map[string]bool)
	for _, h := range l.herbs {
		for _, m := range h.Meridians {
			meridians[m] = true
		}
	}
	return LibraryStats{
		Total:      len(l.herbs),
		Categories: len(l.Categories()),
		Meridians:  len(meridians),
		Source:     "本草典开放数据 v1 · CC BY-SA 4.0",
	}
}

func main() {
	library, err := newHerbLibrary()
	if err != nil {
		log.Fatal(err)
	}
	mygo.Bind(library)

	mygo.App.WhenReady(func() {
		mygo.NewWindow(mygo.WindowOptions{
			Title:           "本草典 · 中药材查询",
			Width:           1280,
			Height:          860,
			MinWidth:        900,
			MinHeight:       600,
			BackgroundColor: "#f7f3ea",
			StateKey:        "main",
			URL:             "/",
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
