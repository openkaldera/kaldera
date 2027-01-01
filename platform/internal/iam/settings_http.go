package iam

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/openkaldera/kaldera/platform/internal/apierr"

	"github.com/openkaldera/kaldera/platform/internal/server"
)

// GET /v1/settings/public: names and defaults for the sign-in page; no token needed, nothing personal in it.
func (s *Service) publicSettings(w http.ResponseWriter, r *http.Request) {
	v, err := s.GetSettings(r.Context())
	if err != nil {
		slog.Error("iam: settings", "err", err)
		writeError(w, http.StatusServiceUnavailable, "settings unavailable")
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	writeJSON(w, http.StatusOK, map[string]any{"settings": v.Settings.Public(), "version": v.Version, "exercise": server.Exercise()})
}

// GET /v1/settings: the whole document, for any signed-in caller.
func (s *Service) settings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.caller(w, r); !ok {
		return
	}
	v, err := s.GetSettings(r.Context())
	if err != nil {
		slog.Error("iam: settings", "err", err)
		writeError(w, http.StatusServiceUnavailable, "settings unavailable")
		return
	}
	writeJSON(w, http.StatusOK, v)
}

type putSettingsReq struct {
	Version  int      `json:"version"`
	Settings Settings `json:"settings"`
}

// PUT /v1/settings {version, settings}: admin; 409 with the current document when someone else saved first.
func (s *Service) putSettings(w http.ResponseWriter, r *http.Request, actor string) {
	var req putSettingsReq
	if !decode(w, r, &req) {
		return
	}
	cur, err := s.GetSettings(r.Context())
	if err != nil {
		slog.Error("iam: settings", "err", err)
		writeError(w, http.StatusServiceUnavailable, "settings unavailable")
		return
	}
	if mfaPolicy(cur.Settings.Security.MFA) != mfaPolicy(req.Settings.Security.MFA) && !s.recentMFA(w, r) {
		return
	}
	v, err := s.PutSettings(r.Context(), actor, req.Version, req.Settings)
	switch {
	case errors.Is(err, ErrSettingsConflict):
		cur, _ := s.GetSettings(r.Context())
		apierr.WriteProblem(w, apierr.EditConflict, apierr.Problem{Detail: err.Error(), Details: map[string]any{"current": cur}})
	case errors.Is(err, ErrInvalidSettings):
		writeError(w, http.StatusBadRequest, err.Error())
	case err != nil:
		slog.Error("iam: put settings", "err", err)
		writeError(w, http.StatusInternalServerError, "could not save the settings")
	default:
		writeJSON(w, http.StatusOK, v)
	}
}
