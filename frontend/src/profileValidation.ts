export type ProfileFormValues = {
  name: string;
  bio?: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

export type ProfileValidation = { ok: true } | { ok: false; message: string };

export function validateProfileChanges(values: ProfileFormValues): ProfileValidation {
  if (values.name.trim().length < 2 || values.name.trim().length > 80) {
    return { ok: false, message: "Your name must contain 2 to 80 characters." };
  }
  if ((values.bio ?? "").length > 280) {
    return { ok: false, message: "Your bio must be 280 characters or fewer." };
  }
  if (values.newPassword) {
    if (values.newPassword.length < 8) {
      return { ok: false, message: "New password must be at least 8 characters." };
    }
    if (values.newPassword !== values.confirmPassword) {
      return { ok: false, message: "New passwords do not match." };
    }
  }
  return { ok: true };
}