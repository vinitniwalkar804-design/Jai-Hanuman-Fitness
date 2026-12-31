export function passwordProblem(password: string): string | null {
  if (password.length < 8 || password.length > 72) {
    return 'Use 8 to 72 characters.';
  }

  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Include at least one letter and one number.';
  }

  if (/\s/.test(password)) {
    return 'Passwords cannot contain spaces.';
  }

  return null;
}
