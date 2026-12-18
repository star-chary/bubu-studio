package persistence

import (
	"testing"
)

func groupedSnapshot() Snapshot {
	s := testSnapshot()
	s.Groups = []CanvasGroup{{ID: "30000000-0000-4000-8000-000000000001", Name: "分镜", Color: "blue"}, {ID: "30000000-0000-4000-8000-000000000002", Name: "文案", Color: "gray"}}
	s.FormatVersion = 2
	s.Nodes[0].GroupID = s.Groups[0].ID
	textID := "40000000-0000-4000-8000-000000000001"
	s.Nodes[0].Data.TextReferenceIDs = []string{textID}
	s.Nodes = append(s.Nodes, Node{ID: textID, GroupID: s.Groups[1].ID, Data: NodeData{Kind: "text", Name: "描述", Text: "清晨"}})
	return s
}

func TestCanvasGroups(t *testing.T) {
	for _, color := range []string{"gray", "teal", "blue", "indigo", "purple", "green", "yellow", "orange", "red", "pink"} {
		s := groupedSnapshot()
		s.Groups[0].Color = color
		if err := s.Validate(); err != nil {
			t.Errorf("rejected group color %s: %v", color, err)
		}
	}
	for name, edit := range map[string]func(*Snapshot){
		"legacy format": func(s *Snapshot) { s.FormatVersion = 1 },
		"duplicate":     func(s *Snapshot) { s.Groups[1].ID = s.Groups[0].ID },
		"dangling":      func(s *Snapshot) { s.Nodes[0].GroupID = nodeID },
		"empty":         func(s *Snapshot) { s.Nodes[0].GroupID = "" },
		"invalid color": func(s *Snapshot) { s.Groups[1].Color = "invalid" },
		"blank":         func(s *Snapshot) { s.Groups[0].Name = "  " },
	} {
		s := groupedSnapshot()
		edit(&s)
		if s.Validate() == nil {
			t.Errorf("accepted %s", name)
		}
	}
}

func TestCanvasGroupRoundTrip(t *testing.T) {
	db := testDB(t)
	ctx := t.Context()
	s := groupedSnapshot()
	s.Groups[0].Color = "pink"
	v, err := db.SaveOwnedCanvas(ctx, canvasID, testUserID, 1, s)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := db.Canvas(ctx, canvasID)
	if err != nil || len(saved.Snapshot.Groups) != 2 || saved.Snapshot.Groups[0] != s.Groups[0] || saved.Snapshot.Nodes[0].GroupID != s.Groups[0].ID {
		t.Fatalf("groups not restored: %v", err)
	}
	s.Groups = nil
	for i := range s.Nodes {
		s.Nodes[i].GroupID = ""
	}
	s.FormatVersion = 1
	if _, err = db.SaveOwnedCanvas(ctx, canvasID, testUserID, v, s); err != ErrConflict {
		t.Fatalf("legacy save should conflict, got %v", err)
	}
	s.FormatVersion = 2
	if _, err = db.SaveOwnedCanvas(ctx, canvasID, testUserID, v, s); err != nil {
		t.Fatal(err)
	}
	saved, err = db.Canvas(ctx, canvasID)
	if err != nil || len(saved.Snapshot.Groups) != 0 || len(saved.Snapshot.Nodes[0].Data.TextReferenceIDs) != 1 {
		t.Fatal("ungroup lost cross-group reference")
	}
}
