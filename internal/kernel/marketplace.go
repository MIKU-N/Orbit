package kernel

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"orbit/internal/config"
	"orbit/internal/plugin"
)

const (
	marketplaceKVPluginID    = "_orbit.marketplace"
	marketplaceKVSourcesKey  = "sources"
	defaultMarketRepo        = "MIKU-N/Orbit-Plugins"
	defaultMarketBranch      = "main"
	defaultMarketRegPath     = "registry.json"
	marketCacheTTL           = 15 * time.Minute
	maxMarketRegistryBytes   = 2 << 20
	maxMarketZipBytes        = 10 << 20
)

var (
	validGitHubRepoRe = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)

	// RecommendedMarketPluginIDs lists the community plugins recommended during first-run setup.
	RecommendedMarketPluginIDs = []string{
		"community.clock",
		"community.hitokoto",
		"community.weather",
	}
)

type MarketSource struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Repo         string `json:"repo"`                   // "owner/repo" or full http(s) registry URL
	Branch       string `json:"branch"`                 // default "main"
	RegistryPath string `json:"registryPath"`           // default "registry.json"
	Mirror       string `json:"mirror"`                 // "auto" | "jsdelivr" | "direct" | "custom"
	CustomMirror string `json:"customMirror,omitempty"` // optional proxy prefix, e.g. https://gh-proxy.com/
	Enabled      bool   `json:"enabled"`
	Builtin      bool   `json:"builtin,omitempty"`
}

type MarketRegistry struct {
	SchemaVersion int                 `json:"schemaVersion"`
	Name          string              `json:"name"`
	Description   string              `json:"description"`
	Repo          string              `json:"repo"`
	UpdatedAt     string              `json:"updatedAt"`
	Plugins       []MarketPluginEntry `json:"plugins"`
}

type MarketChangelogEntry struct {
	Version string   `json:"version"`
	Date    string   `json:"date,omitempty"`
	Changes []string `json:"changes,omitempty"`
}

type MarketPluginEntry struct {
	ID              string                 `json:"id"`
	Name            string                 `json:"name"`
	Version         string                 `json:"version"`
	Description     string                 `json:"description"`
	Author          string                 `json:"author"`
	Icon            string                 `json:"icon"`
	Category        string                 `json:"category"`
	Tags            []string               `json:"tags,omitempty"`
	MinOrbitVersion string                 `json:"minOrbitVersion,omitempty"`
	RenderMode      string                 `json:"renderMode,omitempty"`
	Permissions     []string               `json:"permissions,omitempty"`
	ProxyHosts      []string               `json:"proxyHosts,omitempty"`
	HasConfigFields bool                   `json:"hasConfigFields,omitempty"`
	HasSecretFields bool                   `json:"hasSecretFields,omitempty"`
	DownloadPath    string                 `json:"downloadPath,omitempty"`
	DownloadURL     string                 `json:"downloadUrl,omitempty"`
	SHA256          string                 `json:"sha256,omitempty"`
	SizeBytes       int64                  `json:"sizeBytes,omitempty"`
	Homepage        string                 `json:"homepage,omitempty"`
	UpdatedAt       string                 `json:"updatedAt,omitempty"`
	ReleaseNotes    string                 `json:"releaseNotes,omitempty"`
	Changelog       []MarketChangelogEntry `json:"changelog,omitempty"`
}

type MarketSourceStatus struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Repo        string `json:"repo"`
	Branch      string `json:"branch"`
	Mirror      string `json:"mirror"`
	Enabled     bool   `json:"enabled"`
	Builtin     bool   `json:"builtin,omitempty"`
	OK          bool   `json:"ok"`
	Cached      bool   `json:"cached"`
	Channel     string `json:"channel,omitempty"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
	PluginCount int    `json:"pluginCount"`
	Error       string `json:"error,omitempty"`
}

type MarketCatalogItem struct {
	MarketPluginEntry
	SourceID         string `json:"sourceId"`
	SourceName       string `json:"sourceName"`
	SourceRepo       string `json:"sourceRepo"`
	Installed        bool   `json:"installed"`
	InstalledVersion string `json:"installedVersion,omitempty"`
	HasUpdate        bool   `json:"hasUpdate"`
	Compatible       bool   `json:"compatible"`
	IsBuiltinShadow  bool   `json:"isBuiltinShadow,omitempty"`
}

type cachedMarketReg struct {
	reg       MarketRegistry
	channel   string
	fetchedAt time.Time
}

type MarketplaceService struct {
	dataDir string
	mu      sync.RWMutex
	cache   map[string]cachedMarketReg
}

func NewMarketplaceService(dataDir string) *MarketplaceService {
	return &MarketplaceService{
		dataDir: dataDir,
		cache:   make(map[string]cachedMarketReg),
	}
}

func defaultMarketSources() []MarketSource {
	return []MarketSource{
		{
			ID:           "official-community",
			Name:         "Orbit 社区插件市场",
			Repo:         defaultMarketRepo,
			Branch:       defaultMarketBranch,
			RegistryPath: defaultMarketRegPath,
			Mirror:       "auto",
			Enabled:      true,
			Builtin:      true,
		},
	}
}

func isDirectRegistryURL(raw string) bool {
	low := strings.ToLower(strings.TrimSpace(raw))
	return strings.HasPrefix(low, "http://") || strings.HasPrefix(low, "https://")
}

func normalizeMarketSource(src MarketSource, idx int) (MarketSource, error) {
	src.Name = strings.TrimSpace(src.Name)
	src.Repo = strings.TrimSpace(src.Repo)
	src.Branch = strings.TrimSpace(src.Branch)
	src.RegistryPath = strings.TrimPrefix(strings.TrimSpace(src.RegistryPath), "/")
	src.Mirror = strings.ToLower(strings.TrimSpace(src.Mirror))
	src.CustomMirror = strings.TrimSpace(src.CustomMirror)

	if src.Repo == "" {
		return src, errors.New("仓库地址不能为空")
	}

	// Normalize GitHub web URLs (e.g. https://github.com/owner/repo[/tree/branch]) into owner/repo
	if isDirectRegistryURL(src.Repo) {
		parsed, err := url.Parse(src.Repo)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			return src, errors.New("市场源 URL 格式无效")
		}
		if strings.EqualFold(parsed.Hostname(), "github.com") {
			segs := strings.Split(strings.Trim(parsed.Path, "/"), "/")
			if len(segs) >= 2 {
				owner := segs[0]
				repoName := strings.TrimSuffix(segs[1], ".git")
				src.Repo = owner + "/" + repoName
				if len(segs) >= 4 && segs[2] == "tree" && src.Branch == "" {
					src.Branch = segs[3]
				}
			}
		}
	}

	if !isDirectRegistryURL(src.Repo) {
		src.Repo = strings.TrimSuffix(strings.Trim(src.Repo, "/"), ".git")
		if !validGitHubRepoRe.MatchString(src.Repo) {
			return src, fmt.Errorf("无效的 GitHub 仓库格式 %q（示例：MIKU-N/Orbit-Plugins）", src.Repo)
		}
	}

	if src.Branch == "" {
		src.Branch = defaultMarketBranch
	}
	if src.RegistryPath == "" {
		src.RegistryPath = defaultMarketRegPath
	}
	if strings.Contains(src.RegistryPath, "..") {
		return src, errors.New("registryPath 不能包含 ..")
	}

	switch src.Mirror {
	case "", "auto", "jsdelivr", "direct", "custom":
		if src.Mirror == "" {
			src.Mirror = "auto"
		}
	default:
		src.Mirror = "auto"
	}

	if src.CustomMirror != "" {
		parsed, err := url.Parse(src.CustomMirror)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			return src, errors.New("自定义加速代理前缀必须为有效的 http/https 地址")
		}
		if !strings.HasSuffix(src.CustomMirror, "/") {
			src.CustomMirror += "/"
		}
	}

	if src.Name == "" {
		src.Name = src.Repo
	}
	src.ID = sanitizeSourceID(src.ID, src.Repo, idx)
	if src.ID == "official-community" {
		src.Builtin = true
	}
	return src, nil
}

func sanitizeSourceID(rawID, repo string, idx int) string {
	base := strings.ToLower(strings.TrimSpace(rawID))
	if base == "" {
		base = strings.ToLower(repo)
	}
	var b strings.Builder
	for _, r := range base {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		} else if r == '/' || r == '.' || r == ' ' {
			b.WriteByte('-')
		}
	}
	out := strings.Trim(b.String(), "-_")
	if out == "" {
		out = fmt.Sprintf("source-%d", idx+1)
	}
	if len(out) > 48 {
		out = out[:48]
	}
	return out
}

func (k *Kernel) loadMarketSources(ctx context.Context) []MarketSource {
	raw, found, err := k.KV(marketplaceKVPluginID).Get(ctx, 0, marketplaceKVSourcesKey)
	if err != nil || !found || len(raw) == 0 {
		return defaultMarketSources()
	}
	var list []MarketSource
	if err := json.Unmarshal(raw, &list); err != nil || len(list) == 0 {
		return defaultMarketSources()
	}
	out := make([]MarketSource, 0, len(list))
	seen := make(map[string]bool)
	for i, s := range list {
		norm, err := normalizeMarketSource(s, i)
		if err != nil {
			continue
		}
		if seen[norm.ID] {
			continue
		}
		seen[norm.ID] = true
		out = append(out, norm)
	}
	if len(out) == 0 {
		return defaultMarketSources()
	}
	return out
}

func (k *Kernel) saveMarketSources(ctx context.Context, sources []MarketSource) ([]MarketSource, error) {
	if len(sources) == 0 {
		sources = defaultMarketSources()
	}
	if len(sources) > 20 {
		return nil, errors.New("最多配置 20 个插件市场源")
	}
	clean := make([]MarketSource, 0, len(sources))
	seen := make(map[string]bool)
	for i, s := range sources {
		norm, err := normalizeMarketSource(s, i)
		if err != nil {
			return nil, err
		}
		if seen[norm.ID] {
			norm.ID = fmt.Sprintf("%s-%d", norm.ID, i+1)
		}
		seen[norm.ID] = true
		clean = append(clean, norm)
	}
	raw, err := json.Marshal(clean)
	if err != nil {
		return nil, err
	}
	if err := k.KV(marketplaceKVPluginID).Set(ctx, 0, marketplaceKVSourcesKey, raw); err != nil {
		return nil, err
	}
	return clean, nil
}

type fetchCandidate struct {
	channel string
	url     string
	timeout time.Duration
}

func buildMarketCandidates(src MarketSource, relPath string, preferFresh bool) ([]fetchCandidate, error) {
	cleanRel := strings.TrimPrefix(path.Clean("/"+strings.TrimSpace(relPath)), "/")
	if cleanRel == "" || strings.Contains(cleanRel, "..") {
		return nil, errors.New("无效的资源路径")
	}

	if isDirectRegistryURL(src.Repo) {
		if relPath == src.RegistryPath {
			return []fetchCandidate{{channel: "direct", url: src.Repo, timeout: 8 * time.Second}}, nil
		}
		base, err := url.Parse(src.Repo)
		if err != nil {
			return nil, err
		}
		relRef, err := url.Parse(cleanRel)
		if err != nil {
			return nil, err
		}
		resolved := base.ResolveReference(relRef).String()
		return []fetchCandidate{{channel: "direct", url: resolved, timeout: 10 * time.Second}}, nil
	}

	rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", src.Repo, src.Branch, cleanRel)
	fastlyURL := fmt.Sprintf("https://fastly.jsdelivr.net/gh/%s@%s/%s", src.Repo, src.Branch, cleanRel)
	jsdmirrorURL := fmt.Sprintf("https://cdn.jsdmirror.com/gh/%s@%s/%s", src.Repo, src.Branch, cleanRel)
	cdnJsdelivrURL := fmt.Sprintf("https://cdn.jsdelivr.net/gh/%s@%s/%s", src.Repo, src.Branch, cleanRel)

	var customURL string
	if src.CustomMirror != "" {
		customURL = src.CustomMirror + rawURL
	}

	switch src.Mirror {
	case "direct":
		return []fetchCandidate{{channel: "github-raw", url: rawURL, timeout: 8 * time.Second}}, nil
	case "jsdelivr":
		return []fetchCandidate{
			{channel: "fastly.jsdelivr", url: fastlyURL, timeout: 6 * time.Second},
			{channel: "jsdmirror", url: jsdmirrorURL, timeout: 6 * time.Second},
			{channel: "cdn.jsdelivr", url: cdnJsdelivrURL, timeout: 6 * time.Second},
		}, nil
	case "custom":
		out := make([]fetchCandidate, 0, 3)
		if customURL != "" {
			out = append(out, fetchCandidate{channel: "custom-mirror", url: customURL, timeout: 8 * time.Second})
		}
		out = append(out,
			fetchCandidate{channel: "github-raw", url: rawURL, timeout: 6 * time.Second},
			fetchCandidate{channel: "fastly.jsdelivr", url: fastlyURL, timeout: 6 * time.Second},
		)
		return out, nil
	default: // "auto"
		out := make([]fetchCandidate, 0, 5)
		if customURL != "" {
			out = append(out, fetchCandidate{channel: "custom-mirror", url: customURL, timeout: 6 * time.Second})
		}
		if preferFresh {
			out = append(out,
				fetchCandidate{channel: "github-raw", url: rawURL, timeout: 4500 * time.Millisecond},
				fetchCandidate{channel: "fastly.jsdelivr", url: fastlyURL, timeout: 6 * time.Second},
				fetchCandidate{channel: "jsdmirror", url: jsdmirrorURL, timeout: 6 * time.Second},
				fetchCandidate{channel: "cdn.jsdelivr", url: cdnJsdelivrURL, timeout: 6 * time.Second},
			)
		} else {
			out = append(out,
				fetchCandidate{channel: "fastly.jsdelivr", url: fastlyURL, timeout: 5 * time.Second},
				fetchCandidate{channel: "jsdmirror", url: jsdmirrorURL, timeout: 5 * time.Second},
				fetchCandidate{channel: "github-raw", url: rawURL, timeout: 6 * time.Second},
				fetchCandidate{channel: "cdn.jsdelivr", url: cdnJsdelivrURL, timeout: 6 * time.Second},
			)
		}
		return out, nil
	}
}

func (k *Kernel) fetchFromCandidates(ctx context.Context, candidates []fetchCandidate, maxBytes int64) ([]byte, string, error) {
	var lastErr error
	for _, c := range candidates {
		reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
		req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, c.url, nil)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		req.Header.Set("User-Agent", "Orbit-Marketplace/"+config.Version)
		req.Header.Set("Accept", "*/*")

		client := k.HTTPClient(c.timeout, false)
		resp, err := client.Do(req)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		data, readErr := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
		_ = resp.Body.Close()
		cancel()

		if readErr != nil {
			lastErr = readErr
			continue
		}
		if resp.StatusCode != http.StatusOK {
			lastErr = fmt.Errorf("%s 返回 HTTP %d", c.channel, resp.StatusCode)
			continue
		}
		if int64(len(data)) > maxBytes {
			return nil, c.channel, fmt.Errorf("下载内容超过大小限制 (%d MB)", maxBytes>>20)
		}
		return data, c.channel, nil
	}
	if lastErr == nil {
		lastErr = errors.New("没有可用的市场镜像通道")
	}
	return nil, "", lastErr
}

func (m *MarketplaceService) diskCachePath(sourceID string) string {
	return filepath.Join(m.dataDir, "cache", "marketplace", sanitizeSourceID(sourceID, "src", 0)+".json")
}

func normalizeMarketPluginEntry(entry MarketPluginEntry) MarketPluginEntry {
	entry.ID = strings.ToLower(strings.TrimSpace(entry.ID))
	entry.Version = strings.TrimSpace(entry.Version)
	entry.ReleaseNotes = strings.TrimSpace(entry.ReleaseNotes)

	if len(entry.Changelog) > 0 {
		cleanLog := make([]MarketChangelogEntry, 0, len(entry.Changelog))
		for _, ce := range entry.Changelog {
			ver := strings.TrimSpace(ce.Version)
			date := strings.TrimSpace(ce.Date)
			var changes []string
			for _, line := range ce.Changes {
				line = strings.TrimSpace(line)
				if line != "" {
					changes = append(changes, line)
				}
			}
			if ver == "" && len(changes) == 0 {
				continue
			}
			cleanLog = append(cleanLog, MarketChangelogEntry{
				Version: ver,
				Date:    date,
				Changes: changes,
			})
		}
		if len(cleanLog) > 0 {
			entry.Changelog = cleanLog
		} else {
			entry.Changelog = nil
		}
	} else {
		entry.Changelog = nil
	}

	if entry.ReleaseNotes == "" && len(entry.Changelog) > 0 {
		for _, ce := range entry.Changelog {
			if ce.Version != "" && entry.Version != "" && compareSemver(ce.Version, entry.Version) == 0 && len(ce.Changes) > 0 {
				entry.ReleaseNotes = ce.Changes[0]
				break
			}
		}
		if entry.ReleaseNotes == "" && len(entry.Changelog[0].Changes) > 0 {
			entry.ReleaseNotes = entry.Changelog[0].Changes[0]
		}
	}

	return entry
}

func normalizeMarketRegistry(reg *MarketRegistry) {
	if reg.Plugins == nil {
		reg.Plugins = []MarketPluginEntry{}
		return
	}
	for i := range reg.Plugins {
		reg.Plugins[i] = normalizeMarketPluginEntry(reg.Plugins[i])
	}
}

func (m *MarketplaceService) getCachedRegistry(sourceID string) (cachedMarketReg, bool) {
	m.mu.RLock()
	item, ok := m.cache[sourceID]
	m.mu.RUnlock()
	if ok {
		return item, true
	}
	diskPath := m.diskCachePath(sourceID)
	st, err := os.Stat(diskPath)
	if err != nil {
		return cachedMarketReg{}, false
	}
	raw, err := os.ReadFile(diskPath)
	if err != nil {
		return cachedMarketReg{}, false
	}
	var reg MarketRegistry
	if err := json.Unmarshal(raw, &reg); err != nil {
		return cachedMarketReg{}, false
	}
	normalizeMarketRegistry(&reg)
	item = cachedMarketReg{reg: reg, channel: "disk-cache", fetchedAt: st.ModTime()}
	m.mu.Lock()
	m.cache[sourceID] = item
	m.mu.Unlock()
	return item, true
}

func (m *MarketplaceService) saveCachedRegistry(sourceID string, reg MarketRegistry, channel string) {
	now := time.Now()
	m.mu.Lock()
	m.cache[sourceID] = cachedMarketReg{reg: reg, channel: channel, fetchedAt: now}
	m.mu.Unlock()

	diskPath := m.diskCachePath(sourceID)
	_ = os.MkdirAll(filepath.Dir(diskPath), 0o755)
	if raw, err := json.Marshal(reg); err == nil {
		_ = os.WriteFile(diskPath, raw, 0o644)
	}
}

func (k *Kernel) fetchMarketRegistry(ctx context.Context, src MarketSource, forceRefresh bool) (MarketRegistry, string, bool, error) {
	if !forceRefresh {
		if cached, ok := k.market.getCachedRegistry(src.ID); ok && time.Since(cached.fetchedAt) < marketCacheTTL {
			return cached.reg, cached.channel, true, nil
		}
	}

	candidates, err := buildMarketCandidates(src, src.RegistryPath, forceRefresh)
	if err != nil {
		return MarketRegistry{}, "", false, err
	}
	raw, channel, err := k.fetchFromCandidates(ctx, candidates, maxMarketRegistryBytes)
	if err != nil {
		if cached, ok := k.market.getCachedRegistry(src.ID); ok {
			return cached.reg, cached.channel, true, nil
		}
		return MarketRegistry{}, "", false, err
	}

	var reg MarketRegistry
	if err := json.Unmarshal(raw, &reg); err != nil {
		return MarketRegistry{}, channel, false, fmt.Errorf("解析 registry.json 失败: %w", err)
	}
	normalizeMarketRegistry(&reg)
	k.market.saveCachedRegistry(src.ID, reg, channel)
	return reg, channel, false, nil
}

// compareSemver compares two dot-separated version strings (e.g. "0.2.3" vs "1.0.0").
// Returns -1 if a < b, 0 if equal, 1 if a > b.
func compareSemver(a, b string) int {
	parse := func(v string) []int {
		v = strings.TrimSpace(v)
		v = strings.TrimPrefix(strings.TrimPrefix(v, "v"), "V")
		if idx := strings.IndexAny(v, "-+"); idx >= 0 {
			v = v[:idx]
		}
		if v == "" {
			return []int{0, 0, 0}
		}
		parts := strings.Split(v, ".")
		nums := make([]int, 3)
		for i := 0; i < len(parts) && i < 3; i++ {
			n, _ := strconv.Atoi(parts[i])
			nums[i] = n
		}
		return nums
	}
	pa, pb := parse(a), parse(b)
	for i := 0; i < 3; i++ {
		if pa[i] < pb[i] {
			return -1
		}
		if pa[i] > pb[i] {
			return 1
		}
	}
	return 0
}

func peekZipManifest(data []byte) (plugin.Manifest, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return plugin.Manifest{}, fmt.Errorf("无效的 .zip 压缩包: %w", err)
	}
	var manifestRaw []byte
	for _, f := range zr.File {
		slash := filepath.ToSlash(f.Name)
		if slash == "manifest.json" || (strings.HasSuffix(slash, "/manifest.json") && strings.Count(slash, "/") == 1) {
			rc, err := f.Open()
			if err != nil {
				return plugin.Manifest{}, err
			}
			manifestRaw, err = io.ReadAll(io.LimitReader(rc, 512<<10))
			_ = rc.Close()
			if err != nil {
				return plugin.Manifest{}, err
			}
			break
		}
	}
	if len(manifestRaw) == 0 {
		return plugin.Manifest{}, errors.New("插件包缺少 manifest.json")
	}
	var m plugin.Manifest
	if err := json.Unmarshal(manifestRaw, &m); err != nil {
		return plugin.Manifest{}, fmt.Errorf("解析插件 manifest.json 失败: %w", err)
	}
	m.Tier = "community"
	m.Source = "external"
	if err := plugin.ValidateManifest(&m); err != nil {
		return plugin.Manifest{}, err
	}
	return m, nil
}

func (k *Kernel) handleListMarketSources(w http.ResponseWriter, r *http.Request) {
	sources := k.loadMarketSources(r.Context())
	plugin.WriteJSON(w, http.StatusOK, map[string]any{
		"sources": sources,
	})
}

func (k *Kernel) handleSaveMarketSources(w http.ResponseWriter, r *http.Request) {
	u := k.CurrentUser(r)
	if u.Role != "admin" {
		plugin.WriteErr(w, http.StatusForbidden, "仅管理员可管理插件市场源")
		return
	}
	var req struct {
		Sources []MarketSource `json:"sources"`
	}
	if err := plugin.DecodeJSON(r, &req); err != nil {
		plugin.WriteErr(w, http.StatusBadRequest, "请求参数格式有误")
		return
	}
	saved, err := k.saveMarketSources(r.Context(), req.Sources)
	if err != nil {
		plugin.WriteErr(w, http.StatusBadRequest, err.Error())
		return
	}
	// Clear in-memory cache so updated sources/mirrors take effect immediately
	k.market.mu.Lock()
	k.market.cache = make(map[string]cachedMarketReg)
	k.market.mu.Unlock()

	plugin.WriteJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"sources": saved,
	})
}

func (k *Kernel) handleMarketCatalog(w http.ResponseWriter, r *http.Request) {
	forceRefresh := r.URL.Query().Get("refresh") == "1"
	sources := k.loadMarketSources(r.Context())

	k.mu.RLock()
	installedVersions := make(map[string]string, len(k.externals))
	for id, ext := range k.externals {
		installedVersions[id] = ext.manifest.Version
	}
	builtinIDs := make(map[string]bool, len(k.builtins))
	for id := range k.builtins {
		builtinIDs[id] = true
	}
	k.mu.RUnlock()

	statuses := make([]MarketSourceStatus, 0, len(sources))
	items := make([]MarketCatalogItem, 0)
	updateCount := 0

	for _, src := range sources {
		st := MarketSourceStatus{
			ID:      src.ID,
			Name:    src.Name,
			Repo:    src.Repo,
			Branch:  src.Branch,
			Mirror:  src.Mirror,
			Enabled: src.Enabled,
			Builtin: src.Builtin,
		}
		if !src.Enabled {
			statuses = append(statuses, st)
			continue
		}

		reg, channel, cached, err := k.fetchMarketRegistry(r.Context(), src, forceRefresh)
		if err != nil {
			st.Error = err.Error()
			statuses = append(statuses, st)
			continue
		}

		st.OK = true
		st.Cached = cached
		st.Channel = channel
		st.UpdatedAt = reg.UpdatedAt
		st.PluginCount = len(reg.Plugins)
		statuses = append(statuses, st)

		srcDisplayName := src.Name
		if srcDisplayName == "" && reg.Name != "" {
			srcDisplayName = reg.Name
		}

		for _, entry := range reg.Plugins {
			entry = normalizeMarketPluginEntry(entry)
			if !plugin.IsValidPluginID(entry.ID) {
				continue
			}
			instVer, isInstalled := installedVersions[entry.ID]
			compatible := true
			if entry.MinOrbitVersion != "" {
				compatible = compareSemver(config.Version, entry.MinOrbitVersion) >= 0
			}
			hasUpdate := isInstalled && compareSemver(entry.Version, instVer) > 0
			if hasUpdate {
				updateCount++
			}
			items = append(items, MarketCatalogItem{
				MarketPluginEntry: entry,
				SourceID:          src.ID,
				SourceName:        srcDisplayName,
				SourceRepo:        src.Repo,
				Installed:         isInstalled,
				InstalledVersion:  instVer,
				HasUpdate:         hasUpdate,
				Compatible:        compatible,
				IsBuiltinShadow:   builtinIDs[entry.ID],
			})
		}
	}

	sort.SliceStable(items, func(i, j int) bool {
		if items[i].HasUpdate != items[j].HasUpdate {
			return items[i].HasUpdate
		}
		return items[i].ID < items[j].ID
	})

	plugin.WriteJSON(w, http.StatusOK, map[string]any{
		"orbitVersion":   config.Version,
		"fetchedAt":      time.Now().UTC().Format(time.RFC3339),
		"sources":        statuses,
		"plugins":        items,
		"updateCount":    updateCount,
		"recommendedIds": RecommendedMarketPluginIDs,
	})
}

func (k *Kernel) handleMarketInstall(w http.ResponseWriter, r *http.Request) {
	u := k.CurrentUser(r)
	if u.Role != "admin" {
		plugin.WriteErr(w, http.StatusForbidden, "仅管理员可从市场安装插件")
		return
	}

	var req struct {
		SourceID string `json:"sourceId"`
		PluginID string `json:"pluginId"`
	}
	if err := plugin.DecodeJSON(r, &req); err != nil {
		plugin.WriteErr(w, http.StatusBadRequest, "请求参数格式有误")
		return
	}
	req.SourceID = strings.TrimSpace(req.SourceID)
	req.PluginID = strings.ToLower(strings.TrimSpace(req.PluginID))
	if req.SourceID == "" || !plugin.IsValidPluginID(req.PluginID) {
		plugin.WriteErr(w, http.StatusBadRequest, "请提供有效的 sourceId 与 pluginId")
		return
	}

	k.mu.RLock()
	_, isBuiltin := k.builtins[req.PluginID]
	k.mu.RUnlock()
	if isBuiltin {
		plugin.WriteErr(w, http.StatusConflict, "不能覆盖内置官方插件 ID")
		return
	}

	sources := k.loadMarketSources(r.Context())
	var targetSrc *MarketSource
	for i := range sources {
		if sources[i].ID == req.SourceID {
			targetSrc = &sources[i]
			break
		}
	}
	if targetSrc == nil {
		plugin.WriteErr(w, http.StatusNotFound, "指定的插件市场源不存在")
		return
	}

	reg, _, _, err := k.fetchMarketRegistry(r.Context(), *targetSrc, false)
	if err != nil {
		plugin.WriteErr(w, http.StatusBadGateway, "无法获取插件市场索引: "+err.Error())
		return
	}

	var targetEntry *MarketPluginEntry
	for i := range reg.Plugins {
		if strings.EqualFold(strings.TrimSpace(reg.Plugins[i].ID), req.PluginID) {
			targetEntry = &reg.Plugins[i]
			break
		}
	}
	if targetEntry == nil {
		// Retry once with forced refresh in case the registry was just updated
		if freshReg, _, _, freshErr := k.fetchMarketRegistry(r.Context(), *targetSrc, true); freshErr == nil {
			for i := range freshReg.Plugins {
				if strings.EqualFold(strings.TrimSpace(freshReg.Plugins[i].ID), req.PluginID) {
					targetEntry = &freshReg.Plugins[i]
					break
				}
			}
		}
	}
	if targetEntry == nil {
		plugin.WriteErr(w, http.StatusNotFound, "市场源中未找到该插件")
		return
	}

	var candidates []fetchCandidate
	if dlURL := strings.TrimSpace(targetEntry.DownloadURL); dlURL != "" {
		parsed, err := url.Parse(dlURL)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
			plugin.WriteErr(w, http.StatusBadRequest, "插件下载地址无效")
			return
		}
		candidates = []fetchCandidate{{channel: "direct-url", url: dlURL, timeout: 15 * time.Second}}
	} else {
		relPath := strings.TrimSpace(targetEntry.DownloadPath)
		if relPath == "" {
			plugin.WriteErr(w, http.StatusBadRequest, "插件缺少下载地址声明")
			return
		}
		candidates, err = buildMarketCandidates(*targetSrc, relPath, true)
		if err != nil {
			plugin.WriteErr(w, http.StatusBadRequest, err.Error())
			return
		}
		for i := range candidates {
			if candidates[i].timeout < 10*time.Second {
				candidates[i].timeout = 10 * time.Second
			}
		}
	}

	zipBytes, channel, err := k.fetchFromCandidates(r.Context(), candidates, maxMarketZipBytes)
	if err != nil {
		plugin.WriteErr(w, http.StatusBadGateway, "下载插件包失败: "+err.Error())
		return
	}

	// Verify SHA-256 digest if declared in registry.json
	if expectedHash := strings.ToLower(strings.TrimSpace(targetEntry.SHA256)); expectedHash != "" {
		sum := sha256.Sum256(zipBytes)
		actualHash := hex.EncodeToString(sum[:])
		if actualHash != expectedHash {
			plugin.WriteErr(w, http.StatusBadGateway, "插件包 SHA-256 校验失败，已终止安装")
			return
		}
	}

	// Pre-validate manifest ID matches requested pluginId before touching disk
	peeked, err := peekZipManifest(zipBytes)
	if err != nil {
		plugin.WriteErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if peeked.ID != req.PluginID {
		plugin.WriteErr(w, http.StatusBadRequest, fmt.Sprintf("插件包内 manifest.id (%s) 与市场索引 (%s) 不一致", peeked.ID, req.PluginID))
		return
	}

	manifest, err := k.installFromZip(zipBytes)
	if err != nil {
		plugin.WriteErr(w, http.StatusBadRequest, "安装插件失败: "+err.Error())
		return
	}

	plugin.WriteJSON(w, http.StatusCreated, map[string]any{
		"ok":       true,
		"channel":  channel,
		"manifest": manifest,
		"plugins":  k.ListPluginRecords(true),
	})
}
