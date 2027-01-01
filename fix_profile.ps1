param($path)
$lines = Get-Content -Path $path

# Find line indices (0-based)
$startIdx = -1
$endIdx = -1
for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -match '^      <section className="surface-card profile-identity-card">$') {
        $startIdx = $i
    }
    if ($lines[$i] -match '^function AppShell') {
        $endIdx = $i
        break
    }
}

if ($startIdx -ge 0 -and $endIdx -ge 0) {
    $replacement = @'
  return <div className="profile-page page-enter">
    <div className="page-title-row"><div><p className="overline">YOUR ACCOUNT</p><h1>Profile & preferences</h1><p className="page-lede">Keep your identity and sign-in details current across this workspace.</p></div><span className="profile-role-badge"><span className={`${role-dot ${user.role}}`} />{roleLabels[user.role]}</span></div>
    <div className="profile-layout">
      <section className="surface-card profile-identity-card">
        <div className="profile-hero">
          {avatarUrl ? (
            <img src={avatarUrl} alt={user.name} className="profile-hero-avatar-img" />
          ) : (
            <span className="profile-hero-avatar">{initials(user.name)}</span>
          )}
          <div><p className="overline">MEMBER SINCE</p><h2>{user.name}</h2><p>{user.email}</p></div>
        </div>
        <div className="profile-detail-list">
          <div><span>Workspace</span><b>{user.workspace?.name ?? "AtlasIQ workspace"}</b></div>
          <div><span>Access level</span><b>{roleLabels[user.role]}</b></div>
          <div><span>Account status</span><b className="status-positive"><i /> Active</b></div>
        </div>
        <div className="profile-security-note">
          <ShieldCheck size={16} />
          <span><b>Workspace-scoped access</b><small>Your role and permissions are enforced by the AtlasIQ API.</small></span>
        </div>
      </section>
      <form className="surface-card profile-form" onSubmit={submit}>
        <div className="section-heading">
          <div><p className="overline">PERSONAL DETAILS</p><h2>Account information</h2></div>
          <UserCircle size={19} />
        </div>
        <label className="profile-field">
          <span>Display name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={80} required autoComplete="name" />
        </label>
        <label className="profile-field">
          <span>Profile picture</span>
          <div className="profile-avatar-row">
            {avatarUrl ? (
              <img src={avatarUrl} alt="Avatar preview" className="profile-avatar-preview" />
            ) : (
              <span className="profile-avatar-preview-fallback">{initials(user.name)}</span>
            )}
            <div className="profile-avatar-controls">
              <input type="file" accept="image/*" id="avatar-upload-input" className="sr-only" onChange={handleAvatarFile} />
              <label htmlFor="avatar-upload-input" className="button button-light">
                <Upload size={14} /> Choose picture
              </label>
              {avatarUrl && (
                <button type="button" className="button button-light" onClick={() => setAvatarUrl("")}>
                  Remove
                </button>
              )}
              <small>PNG, JPG or GIF up to 2MB.</small>
            </div>
          </div>
        </label>
        <label className="profile-field">
          <span>Email address</span>
          <input value={user.email} readOnly disabled autoComplete="email" />
          <small>Email changes are managed by your workspace administrator.</small>
        </label>
        <div className="profile-divider" />
        <div className="profile-form-heading"><KeyRound size={16} /><div><b>Change password</b><small>Leave these fields blank to keep your current password.</small></div></div>
        <label className="profile-field"><span>Current password</span><input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" /></label>
        <div className="profile-password-grid"><label className="profile-field"><span>New password</span><input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={newPassword ? 8 : undefined} autoComplete="new-password" /></label><label className="profile-field"><span>Confirm password</span><input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={newPassword ? 8 : undefined} autoComplete="new-password" /></label></div>{error && <div className="form-alert" role="alert">{error}</div>}{saved && <div className="profile-saved" role="status"><Check size={15} /> Profile updated successfully.</div>}<div className="profile-form-actions"><div><p className="overline">APPEARANCE</p><span>Use {theme === "dark" ? "light" : "dark"} mode</span></div><button type="button" className="button button-light" onClick={onToggleTheme}>{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}{theme === "dark" ? "Switch to light" : "Switch to dark"}</button><button className="button button-dark" disabled={busy}>{busy ? <span className="spinner" /> : <Check size={15} />}{busy ? "Saving…" : "Save changes"}</button></div></form>
    </div>
  </div>;
'@

    $newLines = @()
    for ($i = 0; $i -lt $startIdx; $i++) { $newLines += $lines[$i] }
    $replacementLines = $replacement -split "`n"
    for ($i = 0; $i -lt $replacementLines.Length; $i++) { $newLines += $replacementLines[$i] }
    for ($i = $endIdx; $i -lt $lines.Length; $i++) { $newLines += $lines[$i] }
    
    Set-Content -Path $path -Value $newLines -Encoding UTF8
    Write-Host "Replaced lines $startIdx through $($endIdx - 1)."
} else {
    Write-Host "startIdx=$startIdx endIdx=$endIdx"
}