package clipboard_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"orbit/internal/config"
	"orbit/internal/db"
	"orbit/internal/kernel"
	"orbit/internal/plugins/clipboard"
)

type listClipsResp struct {
	Clips        []db.Clip `json:"clips"`
	MaxClips     int       `json:"max_clips"`
	PinnedCount  int       `json:"pinned_count"`
	RollingCount int       `json:"rolling_count"`
	RollingLimit int       `json:"rolling_limit"`
}

func setupClipboardTest(t *testing.T, maxClips int) (http.Handler, []*http.Cookie) {
	t.Helper()
	dir := t.TempDir()
	cfg := config.Config{
		Addr:      "127.0.0.1:0",
		DataDir:   dir,
		JWTSecret: []byte("test-secret-0123456789abcdef0123456789"),
		MaxClips:  maxClips,
	}
	conn, err := db.Open(dir)
	if err != nil {
		t.Fatalf("db open: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	k := kernel.New(conn, &cfg)
	if err := k.Register(clipboard.New()); err != nil {
		t.Fatalf("register clipboard: %v", err)
	}
	h := k.Routes()

	req := httptest.NewRequest(http.MethodPost, "/api/auth/setup", bytes.NewBufferString(`{"username":"admin","password":"password123"}`))
	req.RemoteAddr = "192.168.1.20:54321"
	req.Header.Set("Content-Type", "application/json")
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusCreated {
		t.Fatalf("setup failed: %d %s", rr.Code, rr.Body.String())
	}
	return h, rr.Result().Cookies()
}

func createClipReq(t *testing.T, h http.Handler, cookies []*http.Cookie, content string) (*httptest.ResponseRecorder, db.Clip) {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"content": content})
	req := httptest.NewRequest(http.MethodPost, "/api/clips", bytes.NewReader(body))
	req.RemoteAddr = "192.168.1.20:54321"
	req.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	var out struct {
		Clip db.Clip `json:"clip"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &out)
	return rr, out.Clip
}

func pinClipReq(t *testing.T, h http.Handler, cookies []*http.Cookie, id int64, pinned bool) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"pinned": pinned})
	req := httptest.NewRequest(http.MethodPatch, fmt.Sprintf("/api/clips/%d", id), bytes.NewReader(body))
	req.RemoteAddr = "192.168.1.20:54321"
	req.Header.Set("Content-Type", "application/json")
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	return rr
}

func listClips(t *testing.T, h http.Handler, cookies []*http.Cookie) listClipsResp {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/clips", nil)
	req.RemoteAddr = "192.168.1.20:54321"
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("list clips failed: %d %s", rr.Code, rr.Body.String())
	}
	var out listClipsResp
	if err := json.Unmarshal(rr.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode list clips: %v", err)
	}
	return out
}

func TestClipboardRollingLimitAndPinnedProtection(t *testing.T) {
	h, cookies := setupClipboardTest(t, 5)

	// Insert 7 unpinned clips; only newest 5 (clip-3..clip-7) should remain
	var created []db.Clip
	for i := 1; i <= 7; i++ {
		rr, c := createClipReq(t, h, cookies, fmt.Sprintf("clip-%d", i))
		if rr.Code != http.StatusCreated {
			t.Fatalf("create clip-%d failed: %d %s", i, rr.Code, rr.Body.String())
		}
		created = append(created, c)
	}

	st := listClips(t, h, cookies)
	if st.MaxClips != 5 || st.PinnedCount != 0 || st.RollingCount != 5 || st.RollingLimit != 5 || len(st.Clips) != 5 {
		t.Fatalf("unexpected initial state: %+v", st)
	}
	if st.Clips[0].Content != "clip-7" || st.Clips[4].Content != "clip-3" {
		t.Fatalf("unexpected clip retention order: first=%s last=%s", st.Clips[0].Content, st.Clips[4].Content)
	}

	// Pin the two oldest surviving clips (clip-3 and clip-4)
	if rr := pinClipReq(t, h, cookies, created[2].ID, true); rr.Code != http.StatusOK {
		t.Fatalf("pin clip-3 failed: %d %s", rr.Code, rr.Body.String())
	}
	if rr := pinClipReq(t, h, cookies, created[3].ID, true); rr.Code != http.StatusOK {
		t.Fatalf("pin clip-4 failed: %d %s", rr.Code, rr.Body.String())
	}

	// Insert 4 more clips (clip-8..clip-11); rolling limit must be 5 - 2 = 3
	for i := 8; i <= 11; i++ {
		rr, _ := createClipReq(t, h, cookies, fmt.Sprintf("clip-%d", i))
		if rr.Code != http.StatusCreated {
			t.Fatalf("create clip-%d failed: %d %s", i, rr.Code, rr.Body.String())
		}
	}

	st = listClips(t, h, cookies)
	if st.PinnedCount != 2 || st.RollingLimit != 3 || st.RollingCount != 3 || len(st.Clips) != 5 {
		t.Fatalf("expected 2 pinned + 3 rolling = 5, got: %+v", st)
	}
	// Pinned items must stay at the top (newest pinned first), followed by newest 3 rolling items
	want := []string{"clip-4", "clip-3", "clip-11", "clip-10", "clip-9"}
	for i, w := range want {
		if st.Clips[i].Content != w {
			t.Fatalf("clips[%d] = %q, want %q (all=%+v)", i, st.Clips[i].Content, w, st.Clips)
		}
	}
	if !st.Clips[0].Pinned || !st.Clips[1].Pinned || st.Clips[2].Pinned {
		t.Fatalf("pinned flags mismatch at top of list")
	}

	// Pin the remaining 3 rolling clips so pinnedCount == maxClips (5)
	for _, c := range st.Clips[2:] {
		if rr := pinClipReq(t, h, cookies, c.ID, true); rr.Code != http.StatusOK {
			t.Fatalf("pin %s failed: %d", c.Content, rr.Code)
		}
	}
	st = listClips(t, h, cookies)
	if st.PinnedCount != 5 || st.RollingLimit != 0 || st.RollingCount != 0 {
		t.Fatalf("expected all 5 pinned and rollingLimit=0, got: %+v", st)
	}

	// Creating another clip when all slots are pinned should return 409 Conflict without evicting pinned items
	rr, _ := createClipReq(t, h, cookies, "clip-overflow")
	if rr.Code != http.StatusConflict {
		t.Fatalf("expected 409 when pinned == maxClips, got %d %s", rr.Code, rr.Body.String())
	}

	// Unpin one item -> rollingLimit becomes 1, new clip succeeds and replaces the unpinned one
	if rr := pinClipReq(t, h, cookies, st.Clips[4].ID, false); rr.Code != http.StatusOK {
		t.Fatalf("unpin failed: %d", rr.Code)
	}
	rr, _ = createClipReq(t, h, cookies, "clip-12")
	if rr.Code != http.StatusCreated {
		t.Fatalf("create clip-12 after unpin failed: %d %s", rr.Code, rr.Body.String())
	}
	st = listClips(t, h, cookies)
	if st.PinnedCount != 4 || st.RollingLimit != 1 || st.RollingCount != 1 || st.Clips[4].Content != "clip-12" {
		t.Fatalf("expected 4 pinned + clip-12 rolling, got: %+v", st)
	}
}

func TestClipboardDefault200CapReturnsAll200(t *testing.T) {
	// Zero MaxClips in Config falls back to DefaultMaxClips (200)
	h, cookies := setupClipboardTest(t, 0)
	for i := 1; i <= 205; i++ {
		rr, _ := createClipReq(t, h, cookies, fmt.Sprintf("item-%d", i))
		if rr.Code != http.StatusCreated {
			t.Fatalf("create item-%d failed: %d", i, rr.Code)
		}
	}
	st := listClips(t, h, cookies)
	if st.MaxClips != config.DefaultMaxClips || len(st.Clips) != 200 || st.RollingCount != 200 {
		t.Fatalf("expected 200 clips retained and returned, got max=%d len=%d rolling=%d", st.MaxClips, len(st.Clips), st.RollingCount)
	}
	if st.Clips[0].Content != "item-205" || st.Clips[199].Content != "item-6" {
		t.Fatalf("unexpected bounds: first=%s last=%s", st.Clips[0].Content, st.Clips[199].Content)
	}
}
