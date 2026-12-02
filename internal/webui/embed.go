package webui

import (
	"bytes"
	"embed"
	"html"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist
var distFS embed.FS

// Handler serves the embedded React/Vite SPA with index.html fallback for client routes.
func Handler() http.Handler {
	return HandlerWithBranding(nil)
}

// HandlerWithBranding serves the embedded React/Vite SPA and dynamically injects
// custom site name and logo metadata into index.html with no-cache headers so
// browser tabs, favicons, apple-touch-icons, and the preboot splash stay in sync.
func HandlerWithBranding(brandingFn func() (name, logo string)) http.Handler {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return http.NotFoundHandler()
	}
	fileServer := http.FileServer(http.FS(sub))
	rawIndex, _ := fs.ReadFile(sub, "index.html")

	serveIndex := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		w.Header().Set("Pragma", "no-cache")
		w.Header().Set("Expires", "0")

		if len(rawIndex) == 0 {
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			fileServer.ServeHTTP(w, r2)
			return
		}

		body := rawIndex
		if brandingFn != nil {
			name, logo := brandingFn()
			body = renderBrandedIndexHTML(rawIndex, name, logo)
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		if r.Method != http.MethodHead {
			_, _ = w.Write(body)
		}
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p == "" || p == "index.html" {
			serveIndex(w, r)
			return
		}
		if f, err := sub.Open(p); err == nil {
			_ = f.Close()
			if strings.HasPrefix(p, "assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "public, max-age=3600")
			}
			fileServer.ServeHTTP(w, r)
			return
		}
		// Fallback to index.html for SPA routes such as /s/:code
		serveIndex(w, r)
	})
}

func faviconMimeType(logoURL string) string {
	clean := logoURL
	if idx := strings.IndexAny(clean, "?#"); idx >= 0 {
		clean = clean[:idx]
	}
	switch strings.ToLower(path.Ext(clean)) {
	case ".svg":
		return "image/svg+xml"
	case ".ico":
		return "image/x-icon"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	default:
		return "image/png"
	}
}

func renderBrandedIndexHTML(raw []byte, siteName, siteLogo string) []byte {
	name := strings.TrimSpace(siteName)
	logo := strings.TrimSpace(siteLogo)
	if name == "" && logo == "" {
		return raw
	}
	out := string(raw)
	if name != "" {
		escName := html.EscapeString(name)
		out = strings.Replace(out, "<title>Orbit · 星轨</title>", "<title>"+escName+"</title>", 1)
		out = strings.Replace(out, `aria-label="正在加载 Orbit"`, `aria-label="正在加载 `+escName+`"`, 1)
		out = strings.Replace(out, `alt="Orbit"`, `alt="`+escName+`"`, 1)
		out = strings.Replace(out, ">\n          Orbit · 星轨\n        </div>", ">\n          "+escName+"\n        </div>", 1)
		out = strings.Replace(out, `class="preboot-title">Orbit · 星轨</div>`, `class="preboot-title">`+escName+`</div>`, 1)
	}
	if logo != "" {
		escLogo := html.EscapeString(logo)
		mime := faviconMimeType(logo)
		out = strings.Replace(
			out,
			`<link rel="icon" type="image/png" href="/favicon.png" />`,
			`<link rel="icon" type="`+mime+`" href="`+escLogo+`" />`,
			1,
		)
		out = strings.Replace(
			out,
			`<link rel="apple-touch-icon" href="/apple-touch-icon.png" />`,
			`<link rel="apple-touch-icon" href="`+escLogo+`" />`,
			1,
		)
		out = strings.Replace(
			out,
			`src="/apple-touch-icon.png"`,
			`src="`+escLogo+`"`,
			1,
		)
	}
	return bytes.Clone([]byte(out))
}
