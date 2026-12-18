import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from 'libphonenumber-js'
import type { CountryCode } from 'libphonenumber-js'
import { supabase, getSessionUser } from '@/lib/supabase'
import { MARKETING_EMAIL_WORDING_VERSION, SMS_WORDING_VERSION } from '@/lib/consent'

/** Normalize phone to digits only for storage and uniqueness checks. */
export function normalizePhoneToDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}

/** Default country when user does not select one (e.g. US for "555-123-4567"). */
export const DEFAULT_PHONE_COUNTRY: CountryCode = 'US'

/** Paid-ad click details carried from the landing pages' CTA to signup. */
export interface AdAttribution {
  utmContent?: string
  tjClickId?: string
  lp?: string
}

export interface PhoneValidationResult {
  valid: boolean
  error?: string
  /** E.164 digits only (e.g. "15551234567") when valid. */
  normalized?: string
}

export interface PhoneCountryOption {
  value: CountryCode
  label: string
  callingCode: string
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

/** Build sorted list of country options for the country-code dropdown (label: "Country name (+code)"). */
export function getPhoneCountryOptions(): PhoneCountryOption[] {
  const countries = getCountries()
  const options: PhoneCountryOption[] = countries.map((code) => {
    const callingCode = getCountryCallingCode(code)
    const name = regionNames.of(code) ?? code
    return { value: code, label: `${name} (+${callingCode})`, callingCode }
  })
  options.sort((a, b) => a.label.localeCompare(b.label))
  const usIndex = options.findIndex((o) => o.value === 'US')
  if (usIndex > 0) {
    const [us] = options.splice(usIndex, 1)
    options.unshift(us)
  }
  return options
}

/**
 * Validates and normalizes a phone number. Uses libphonenumber for format and length rules.
 * @param value Raw input (e.g. "(555) 123-4567", "+44 20 7946 0958")
 * @param country Default country when value has no country code (from the country dropdown).
 */
export function validatePhoneNumber(
  value: string,
  country: CountryCode = DEFAULT_PHONE_COUNTRY,
): PhoneValidationResult {
  const trimmed = value.trim()
  if (!trimmed) {
    return { valid: false, error: 'Phone number is required' }
  }
  const parsed = parsePhoneNumberFromString(trimmed, country)
  if (!parsed) {
    return { valid: false, error: 'Please enter a valid phone number' }
  }
  if (!parsed.isValid()) {
    return { valid: false, error: 'Please enter a valid phone number' }
  }
  const normalized = parsed.format('E.164').replace(/\D/g, '')
  return { valid: true, normalized }
}

export const authAPI = {
  /** Returns true if the phone number is available (not already registered). */
  async checkPhoneAvailable(normalizedPhone: string): Promise<{ available: boolean; error: Error | null }> {
    if (normalizedPhone.length < 10) {
      return { available: true, error: null }
    }
    const { data, error } = await supabase.rpc('check_phone_available', {
      phone_input: normalizedPhone,
    })
    if (error) {
      return { available: false, error }
    }
    return { available: data === true, error: null }
  },

  async signUp(
    email: string,
    password: string,
    firstName: string,
    lastName: string,
    phoneNumber?: string,
    emailRedirectTo?: string,
    landingPath?: string,
    utmSource?: string,
    referrerHost?: string,
    utmCampaign?: string,
    utmMedium?: string,
    trialInviteCode?: string,
    /** Signup checkboxes. Recorded in consent_records by the record_signup_consent trigger. */
    consent?: { marketingEmail: boolean; sms: boolean },
    /** From a /r/CODE link. Recorded in referrals by the record_signup_referral trigger. */
    referralCode?: string,
    /** From the TrafficJunky landing pages. Stored on the profile by record_signup_ad_attribution. */
    adAttribution: AdAttribution = {},
  ) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: emailRedirectTo ?? `${window.location.origin}/dashboard`,
        data: {
          first_name: firstName,
          last_name: lastName,
          phone_number: phoneNumber || null,
          landing_path: landingPath || null,
          utm_source: utmSource || null,
          referrer_host: referrerHost || null,
          utm_campaign: utmCampaign || null,
          utm_medium: utmMedium || null,
          trial_invite_code: trialInviteCode || null,
          referral_code: referralCode || null,
          utm_content: adAttribution.utmContent || null,
          tj_click_id: adAttribution.tjClickId || null,
          lp: adAttribution.lp || null,
          ...(consent
            ? {
                marketing_email_consent: consent.marketingEmail,
                consent_wording_version: MARKETING_EMAIL_WORDING_VERSION,
                sms_consent: consent.sms,
                sms_consent_wording_version: SMS_WORDING_VERSION,
              }
            : {}),
        },
      },
    })

    if (error) {
      console.error('Auth signUp error:', error.message, error)
    }

    return { data, error }
  },

  async signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    return { data, error }
  },

  /**
   * Sends a password recovery email. The link returns the user to `/reset-password`
   * where Supabase consumes the recovery token and establishes a temporary session.
   * Always resolves without disclosing whether the email is registered.
   */
  async requestPasswordReset(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })

    return { error }
  },

  /** Sets a new password for the currently authenticated (or recovery-session) user. */
  async updatePassword(newPassword: string) {
    const { data, error } = await supabase.auth.updateUser({
      password: newPassword,
    })

    return { data, error }
  },

  async signOut() {
    const { error } = await supabase.auth.signOut()
    return { error }
  },

  async getCurrentUser() {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    return { user, error }
  },

  /** Session user without an Auth-server round trip — see getSessionUser. */
  getSessionUser,
}

export function onAuthStateChange(
  callback: Parameters<typeof supabase.auth.onAuthStateChange>[0],
) {
  return supabase.auth.onAuthStateChange(callback)
}

