package kernel

import (
	"context"
	"encoding/json"
	"net/http"

	"orbit/internal/plugin"
)

const (
	onboardingKVPluginID   = "_orbit.onboarding"
	onboardingKVPendingKey = "pending"
)

func (k *Kernel) isOnboardingPending(ctx context.Context) bool {
	if ctx == nil {
		ctx = context.Background()
	}
	raw, found, err := k.KV(onboardingKVPluginID).Get(ctx, 0, onboardingKVPendingKey)
	if err != nil || !found || len(raw) == 0 {
		return false
	}
	var pending bool
	if err := json.Unmarshal(raw, &pending); err != nil {
		return false
	}
	return pending
}

func (k *Kernel) setOnboardingPending(ctx context.Context, pending bool) error {
	if ctx == nil {
		ctx = context.Background()
	}
	raw, err := json.Marshal(pending)
	if err != nil {
		return err
	}
	return k.KV(onboardingKVPluginID).Set(ctx, 0, onboardingKVPendingKey, raw)
}

func (k *Kernel) handleCompleteOnboarding(w http.ResponseWriter, r *http.Request) {
	u := k.CurrentUser(r)
	if u == nil || u.Role != "admin" {
		plugin.WriteErr(w, http.StatusForbidden, "仅管理员可执行此操作")
		return
	}
	if err := k.setOnboardingPending(r.Context(), false); err != nil {
		plugin.WriteErr(w, http.StatusInternalServerError, "database error")
		return
	}
	plugin.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
}
