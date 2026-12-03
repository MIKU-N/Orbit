package kernel

import (
	"encoding/json"
	"testing"
)

func TestProxyTemplateAndNumericVars(t *testing.T) {
	// Verify 11-digit numeric values do not format in scientific notation
	phoneStr, ok := toString(float64(13800138000))
	if !ok || phoneStr != "13800138000" {
		t.Fatalf("expected 13800138000 from toString(float64), got %q (ok=%v)", phoneStr, ok)
	}
	var kvPhone string
	if err := unmarshalScalar(json.RawMessage(`13800138000`), &kvPhone); err != nil || kvPhone != "13800138000" {
		t.Fatalf("expected 13800138000 from unmarshalScalar, got %q (err=%v)", kvPhone, err)
	}

	// Verify zhihuifangdong login body expansion matches upstream MD5 format
	vars := map[string]string{
		"phone":    " 13800138000 ",
		"password": "a1234567",
	}
	got := expandTemplate("username={{url:trim:phone}}&password={{md5:password}}&edition=1", vars)
	want := "username=13800138000&password=5690dddfa28ae085d23518a035707282&edition=1"
	if got != want {
		t.Fatalf("expandTemplate mismatch:\n got: %s\nwant: %s", got, want)
	}

	// Verify word transform strips non-[0-9A-Za-z_] characters (matching official JS /[^\w]/g filter) before MD5
	varsWithSymbol := map[string]string{
		"phone":    "13800138000",
		"password": "a1234567@!",
	}
	gotWord := expandTemplate("username={{url:trim:phone}}&password={{md5:word:password}}&edition=1", varsWithSymbol)
	if gotWord != want {
		t.Fatalf("expandTemplate word+md5 mismatch:\n got: %s\nwant: %s", gotWord, want)
	}
}
