import { createRouter, createWebHistory } from 'vue-router'
import LoginView from '../views/Login.vue'
import RegisterView from '../views/Register.vue'
import ConfirmEmailView from '../views/ConfirmEmail.vue'
import EmailVerifiedView from '../views/EmailVerified.vue'
import OnboardingView from '../views/Onboarding.vue'
import { authAPI } from '@/lib/auth'
import { profileAPI } from '@/lib/profile'
import { employerAPI } from '@/lib/employer'
import { subscriptionAPI } from '@/lib/subscription'
import { partnerPortalAPI, seatsFullFor } from '@/lib/partnerPortal'
import { captureReferral } from '@/lib/referrals'
import { qrRedirect } from '@/lib/qrCampaigns'
import { captureQrScan } from '@/lib/qrScans'
import type { Profile } from '@/types/database'

/** Single source of truth for routes that don't require authentication. */
export const publicPaths = [
  '/',
  '/how-it-works',
  '/pricing',
  '/install-app',
  '/faq',
  '/universities',
  '/international-students',
  '/career-coaches',
  '/outplacement',
  '/workforce',
  '/about',
  '/careers',
  '/support',
  '/contact',
  '/privacy',
  '/terms',
  '/resume-check',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/confirm-email',
  '/email-verified',
  '/unsubscribe',
  '/unsubscribe-success',
  '/ambassadors/apply',
  '/job-alerts',
  '/job-alerts/confirm',
  '/job-alerts/manage',
  '/interview-check',
  '/job-search-check',
  '/jd-decoder',
  '/employer/register',
  '/employer/login',
]

/** Routes that require the user to be an admin. */
const adminPaths = [
  '/admin',
  '/admin/dashboard',
  '/admin/employer-review',
  '/admin/announcements',
  '/admin/admin-management',
  '/admin/job-matching-algorithm',
  '/admin/test-emails',
  '/admin/settings',
  '/admin/dashboard-banner',
  '/admin/user-lifecycle',
  '/admin/seo-performance',
  '/admin/acquisition-channels',
  '/admin/trial-grants',
  '/admin/institutional-leads',
  '/admin/prospects',
  '/admin/partners',
  '/admin/growth-dashboard',
  '/admin/revenue-recovery',
  '/admin/reply-classification',
  '/admin/calls',
  '/admin/call-queue',
  '/admin/email-approvals',
  '/admin/referrals',
]

/** Routes gated on an employer_accounts row instead of a profiles row - employers never
 * go through seeker onboarding, so these are handled separately from the seeker guard
 * logic below rather than folded into the generic protected-path branch. */
const employerPaths = ['/employer/dashboard']

/** Employer auth pages an already-signed-in employer shouldn't see again. */
const employerPublicRedirectPaths = ['/employer/login', '/employer/register']

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  // Search for __TEST_ONLY__ to find test-only routes and related code to remove before production.
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('../views/Home.vue'),
    },
    {
      path: '/how-it-works',
      name: 'how-it-works',
      component: () => import('../views/HowItWorks.vue'),
    },
    {
      path: '/pricing',
      name: 'pricing',
      component: () => import('../views/Pricing.vue'),
    },
    {
      path: '/install-app',
      name: 'install-app',
      component: () => import('../views/InstallApp.vue'),
    },
    {
      path: '/faq',
      name: 'faq',
      component: () => import('../views/FAQ.vue'),
    },
    {
      path: '/universities',
      name: 'universities',
      component: () => import('../views/Universities.vue'),
    },
    {
      path: '/international-students',
      name: 'international-students',
      component: () => import('../views/InternationalStudents.vue'),
    },
    {
      path: '/career-coaches',
      name: 'career-coaches',
      component: () => import('../views/CareerCoaches.vue'),
    },
    {
      path: '/outplacement',
      name: 'outplacement',
      component: () => import('../views/Outplacement.vue'),
    },
    {
      path: '/workforce',
      name: 'workforce',
      component: () => import('../views/Workforce.vue'),
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../views/About.vue'),
    },
    {
      path: '/careers',
      name: 'careers',
      component: () => import('../views/Careers.vue'),
    },
    {
      path: '/support',
      name: 'support',
      component: () => import('../views/Support.vue'),
    },
    {
      path: '/contact',
      redirect: '/support',
    },
    {
      path: '/privacy',
      name: 'privacy',
      component: () => import('../views/Privacy.vue'),
    },
    {
      path: '/terms',
      name: 'terms',
      component: () => import('../views/Terms.vue'),
    },
    {
      path: '/resume-check',
      name: 'resume-check',
      component: () => import('../views/ResumeCheck.vue'),
    },
    {
      path: '/login',
      name: 'login',
      component: LoginView,
    },
    {
      path: '/register',
      name: 'register',
      component: RegisterView,
    },
    {
      path: '/trial/:code',
      name: 'trial-invite',
      component: () => import('../views/TrialInvite.vue'),
    },
    {
      // Referral link: keep the code with the first-touch attribution, count the click, and
      // land on the home page tagged utm_source=referral.
      path: '/r/:code',
      redirect: (to) => {
        captureReferral(String(to.params.code ?? ''))
        return { path: '/', query: { utm_source: 'referral' } }
      },
    },
    {
      // Printed QR code: count the scan, keep the campaign as first touch, and land on the
      // campaign's page tagged utm_source=qr (src/lib/qrCampaigns.ts).
      path: '/go/:campaign',
      redirect: (to) => {
        const target = qrRedirect(String(to.params.campaign ?? ''))
        if (!target) return '/'
        captureQrScan(target)
        return { path: target.path, query: target.query }
      },
    },
    {
      path: '/ambassadors/apply',
      name: 'ambassador-apply',
      component: () => import('../views/AmbassadorApply.vue'),
    },
    {
      path: '/ambassador',
      name: 'ambassador',
      component: () => import('../views/Ambassador.vue'),
    },
    {
      path: '/job-alerts',
      name: 'job-alerts',
      component: () => import('../views/JobAlerts.vue'),
    },
    {
      path: '/job-alerts/confirm',
      name: 'job-alerts-confirm',
      component: () => import('../views/JobAlertsConfirm.vue'),
    },
    {
      path: '/job-alerts/manage',
      name: 'job-alerts-manage',
      component: () => import('../views/JobAlertsManage.vue'),
    },
    {
      path: '/interview-check',
      name: 'interview-check',
      component: () => import('../views/InterviewCheck.vue'),
    },
    {
      path: '/job-search-check',
      name: 'job-search-check',
      component: () => import('../views/JobSearchCheck.vue'),
    },
    {
      path: '/jd-decoder',
      name: 'jd-decoder',
      component: () => import('../views/JdDecoder.vue'),
    },
    {
      path: '/s/:token',
      name: 'shortlist',
      component: () => import('../views/Shortlist.vue'),
    },
    {
      path: '/employer/register',
      name: 'employer-register',
      component: () => import('../views/EmployerRegister.vue'),
    },
    {
      path: '/employer/login',
      name: 'employer-login',
      component: () => import('../views/EmployerLogin.vue'),
    },
    {
      path: '/employer/dashboard',
      name: 'employer-dashboard',
      component: () => import('../views/EmployerDashboard.vue'),
    },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: () => import('../views/ForgotPassword.vue'),
    },
    {
      path: '/reset-password',
      name: 'reset-password',
      component: () => import('../views/ResetPassword.vue'),
    },
    {
      path: '/confirm-email',
      name: 'confirm-email',
      component: ConfirmEmailView,
    },
    {
      path: '/email-verified',
      name: 'email-verified',
      component: EmailVerifiedView,
    },
    {
      path: '/unsubscribe',
      name: 'unsubscribe',
      component: () => import('../views/Unsubscribe.vue'),
    },
    {
      path: '/unsubscribe-success',
      name: 'unsubscribe-success',
      component: () => import('../views/UnsubscribeSuccess.vue'),
    },
    {
      path: '/onboarding',
      name: 'onboarding',
      component: OnboardingView,
    },
    {
      path: '/dashboard',
      name: 'dashboard',
      component: () => import('../views/Dashboard.vue'),
    },
    {
      // TEMP (Free tier removed): plan picker onboarded, non-subscribed users are forced to.
      path: '/choose-plan',
      name: 'choose-plan',
      component: () => import('../views/ChoosePlan.vue'),
    },
    {
      path: '/job/:id',
      name: 'job-detail',
      component: () => import('../views/JobDetail.vue'),
    },
    {
      path: '/interview-practice/:jobMatchId',
      name: 'interview-practice',
      component: () => import('../views/InterviewPractice.vue'),
    },
    {
      path: '/profile',
      name: 'profile',
      component: () => import('../views/Profile.vue'),
    },
    {
      path: '/billing',
      name: 'billing',
      component: () => import('../views/Billing.vue'),
    },
    {
      path: '/premium-tools',
      name: 'premium-tools',
      component: () => import('../views/PremiumTools.vue'),
    },
    {
      path: '/applications',
      name: 'applications',
      component: () => import('../views/Applications.vue'),
    },
    {
      path: '/reveal-requests',
      name: 'reveal-requests',
      component: () => import('../views/RevealRequests.vue'),
    },
    {
      path: '/billing/manage',
      name: 'billing-purchase',
      component: () => import('../views/ManageSubscription.vue'),
    },
    {
      path: '/admin',
      redirect: '/admin/dashboard',
    },
    {
      path: '/admin/dashboard',
      name: 'admin-dashboard',
      component: () => import('../views/AdminDashboard.vue'),
    },
    {
      path: '/admin/admin-management',
      name: 'admin-management',
      component: () => import('../views/AdminAdmins.vue'),
    },
    {
      path: '/admin/employer-review',
      name: 'admin-employer-review',
      component: () => import('../views/AdminEmployerReview.vue'),
    },
    {
      path: '/admin/job-processor',
      redirect: '/admin/dashboard',
    },
    {
      path: '/admin/job-matching-algorithm',
      name: 'admin-job-matching-algorithm',
      component: () => import('../views/AdminJobMatchingAlgorithm.vue'),
    },
    {
      path: '/admin/test-emails',
      name: 'admin-test-emails',
      component: () => import('../views/AdminTestEmails.vue'),
    },
    {
      path: '/admin/settings',
      name: 'admin-settings',
      component: () => import('../views/AdminSettings.vue'),
    },
    {
      path: '/admin/dashboard-banner',
      name: 'admin-dashboard-banner',
      component: () => import('../views/AdminDashboardBanner.vue'),
    },
    {
      path: '/admin/announcements',
      name: 'admin-announcements',
      component: () => import('../views/AdminAnnouncements.vue'),
    },
    {
      path: '/admin/user-lifecycle',
      name: 'admin-user-lifecycle',
      component: () => import('../views/AdminUserLifecycle.vue'),
    },
    {
      path: '/admin/revenue-recovery',
      name: 'admin-revenue-recovery',
      component: () => import('../views/AdminRevenueRecovery.vue'),
    },
    {
      path: '/admin/seo-performance',
      name: 'admin-seo-performance',
      component: () => import('../views/AdminSeoPerformance.vue'),
    },
    {
      path: '/admin/acquisition-channels',
      name: 'admin-acquisition-channels',
      component: () => import('../views/AdminAcquisitionChannel.vue'),
    },
    {
      path: '/admin/trial-grants',
      name: 'admin-trial-grants',
      component: () => import('../views/AdminTrialGrants.vue'),
    },
    {
      path: '/admin/prospects',
      name: 'admin-prospects',
      component: () => import('../views/AdminProspects.vue'),
    },
    {
      path: '/admin/institutional-leads',
      name: 'admin-institutional-leads',
      component: () => import('../views/AdminInstitutionalLeads.vue'),
    },
    {
      path: '/admin/calls',
      name: 'admin-calls',
      component: () => import('../views/AdminCalls.vue'),
    },
    {
      path: '/admin/call-queue',
      name: 'admin-call-queue',
      component: () => import('../views/AdminCallQueue.vue'),
    },
    {
      path: '/admin/reply-classification',
      name: 'admin-reply-classification',
      component: () => import('../views/AdminReplyClassification.vue'),
    },
    {
      path: '/admin/email-approvals',
      name: 'admin-email-approvals',
      component: () => import('../views/AdminEmailApprovals.vue'),
    },
    {
      path: '/admin/referrals',
      name: 'admin-referrals',
      component: () => import('../views/AdminReferrals.vue'),
    },
    {
      path: '/partner',
      name: 'partner-portal',
      component: () => import('../views/PartnerPortal.vue'),
    },
    {
      path: '/partner/report',
      name: 'partner-report',
      component: () => import('../views/PartnerReport.vue'),
    },
    {
      path: '/admin/partners',
      name: 'admin-partners',
      component: () => import('../views/AdminPartners.vue'),
    },
    {
      path: '/admin/partner-dashboard/:leadId',
      name: 'admin-partner-dashboard',
      component: () => import('../views/AdminPartnerDashboard.vue'),
    },
    {
      path: '/admin/growth-dashboard',
      name: 'admin-growth-dashboard',
      component: () => import('../views/AdminGrowthDashboard.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../views/NotFoundPage.vue'),
    },
  ],
  scrollBehavior(_to, _from, savedPosition) {
    // Back/forward: restore browser's saved position
    if (savedPosition) {
      return savedPosition
    }
    // New navigation: scroll to top
    return { left: 0, top: 0 }
  },
})

// Session user for routing. Reads the locally stored session (no Auth-server call), so it
// only touches the network to refresh an expired token. The timeout is a last resort for an
// unreachable Supabase during that refresh; it was 2s on a network getUser() call, which
// bounced signed-in users to /login whenever Auth was slow.
async function getUserWithTimeout(timeoutMs = 10_000) {
  try {
    const authPromise = authAPI.getSessionUser()
    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), timeoutMs)
    })

    const result = await Promise.race([authPromise, timeoutPromise])
    return result
  } catch (error) {
    console.error('Router guard auth timeout/failure:', error)
    return null
  }
}

/** True when the app is running as an installed PWA (not a normal browser tab). */
function isPwaDisplayMode(): boolean {
  if (typeof window === 'undefined') return false
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true
  if (window.matchMedia?.('(display-mode: window-controls-overlay)').matches) return true
  const nav = window.navigator as { standalone?: boolean }
  return nav.standalone === true
}

// Profile id the partner-seat claim was last attempted for (see the guard below).
let seatClaimTriedFor: string | null = null
// Profile id the last-active heartbeat was sent for, once per page load.
let lastActiveTouchedFor: string | null = null

// Router guard to enforce authentication and handle redirects
router.beforeEach(async (to) => {
  // Password recovery links can land on any allowed URL: Supabase falls back to the
  // Site URL when the exact `redirectTo` isn't in its allow-list, and the host will
  // change once we migrate off the Netlify subdomain. Detect the recovery token
  // wherever it lands and always send the user to the reset form. Preserve the token
  // hash so Supabase's detectSessionInUrl can still establish the recovery session.
  const recoveryHash = to.hash || (typeof window !== 'undefined' ? window.location.hash : '')
  if (recoveryHash.includes('type=recovery') && to.path !== '/reset-password') {
    return { path: '/reset-password', hash: recoveryHash }
  }

  const targetPath = to.path
  // /trial/:code and /s/:token (reverse-recruiting shortlists) are the public routes with a
  // dynamic segment, so they can't live in the flat publicPaths list; matched by prefix.
  const isPublicPath =
    publicPaths.includes(targetPath) || targetPath.startsWith('/trial/') || targetPath.startsWith('/s/')
  // Public routes that authenticated users should be redirected away from
  const publicRedirectPaths = ['/', '/login', '/register']

  let user: unknown = null

  // Only attempt Supabase auth lookup when it's actually needed:
  // - for protected paths, or
  // - for login/register redirect logic.
  if (
    !isPublicPath ||
    publicRedirectPaths.includes(targetPath) ||
    employerPublicRedirectPaths.includes(targetPath)
  ) {
    user = await getUserWithTimeout()
  }

  // Helper to fetch user profile (cached within this guard execution to avoid duplicate API calls)
  let profile: Profile | null = null
  const getProfile = async () => {
    if (!user || profile !== null) return profile

    try {
      const { data } = await profileAPI.getCurrentUserProfile()
      profile = data
    } catch (error) {
      console.error('Error fetching user profile:', error)
    }

    return profile
  }

  // Authenticated users should not see login/register; gracefully skip if Supabase is unavailable.
  if (user && publicRedirectPaths.includes(targetPath)) {
    // University staff land on their partner portal, whether or not they also have a
    // (never-onboarded) seeker profile from signing up through /register.
    if (await partnerPortalAPI.isPartnerStaff()) {
      return '/partner'
    }
    const userProfile = await getProfile()
    if (userProfile) {
      return userProfile.onboarding_completed ? '/dashboard' : '/onboarding'
    }
    // No seeker profile - this may be an employer account (employers have no profiles row)
    // rather than an incomplete seeker signup, so check before defaulting to /onboarding.
    const { data: employerAccount } = await employerAPI.getCurrentEmployerAccount()
    if (employerAccount) {
      return '/employer/dashboard'
    }
    return '/onboarding'
  }

  // Authenticated employers shouldn't see their own login/register pages again. A seeker
  // session (no employer_accounts row) falls through and just sees the page normally.
  if (user && employerPublicRedirectPaths.includes(targetPath)) {
    const { data: employerAccount } = await employerAPI.getCurrentEmployerAccount()
    if (employerAccount) {
      return '/employer/dashboard'
    }
  }

  // PWA: last-opened URL can be /install-app; send users to the app instead of the install guide.
  if (targetPath === '/install-app' && isPwaDisplayMode()) {
    user = user ?? (await getUserWithTimeout())
    if (!user) {
      return '/login'
    }
    const userProfile = await getProfile()
    return userProfile?.onboarding_completed ? '/dashboard' : '/onboarding'
  }

  // Public paths don't require authentication; never block these on Supabase.
  if (isPublicPath) {
    return true
  }

  // Protected paths require authentication; if we couldn't confirm a user (including timeout), send to login.
  // Preserve the intended destination so login can return the user there afterward (e.g. an
  // emailed deep link like /reveal-requests, opened while signed out).
  if (!user) {
    if (employerPaths.includes(targetPath)) {
      return { path: '/employer/login', query: { redirect: to.fullPath } }
    }
    return { path: '/login', query: { redirect: to.fullPath } }
  }

  // Employer routes are gated on an employer_accounts row, not a profiles row - employers
  // never go through seeker onboarding, so this is handled entirely separately from the
  // seeker profile/onboarding logic below.
  if (employerPaths.includes(targetPath)) {
    const { data: employerAccount } = await employerAPI.getCurrentEmployerAccount()
    return employerAccount ? true : '/employer/login'
  }

  // Partner portal: any signed-in user may open it; the partner-portal edge function
  // decides what (if anything) they can see. No seeker onboarding for staff.
  // Same for the ambassador page (get_my_ambassador_summary decides).
  if (targetPath === '/partner' || targetPath === '/partner/report' || targetPath === '/ambassador') {
    return true
  }

  let userProfile = await getProfile()

  // Students of a partner university get their seat on first sign-in after their email
  // is verified (and existing users once their university is set up). Tried once per
  // profile per page load, and before the choose-plan gate below so a seat holder is
  // never asked to pay.
  if (userProfile && !userProfile.trial_grant_id && !userProfile.org_account_id && seatClaimTriedFor !== userProfile.id) {
    seatClaimTriedFor = userProfile.id
    const claim = await partnerPortalAPI.claimSeat()
    seatsFullFor.value = claim.status === 'full' ? claim.organization : null
    if (claim.status === 'claimed') {
      profile = null
      userProfile = await getProfile()
    }
  }

  // Engagement heartbeat for partner dashboards ("active in the last 30 days"). Fire and
  // forget; the RPC itself throttles writes to one per hour.
  if (userProfile && lastActiveTouchedFor !== userProfile.id) {
    lastActiveTouchedFor = userProfile.id
    void partnerPortalAPI.touchLastActive()
  }

  // If onboarding is not complete, force ANY protected path (including `/dashboard`, `/profile`, `/billing`, etc.)
  // to `/onboarding`. The only allowed authenticated route in this state is `/onboarding` itself.
  if (!userProfile?.onboarding_completed) {
    // University staff aren't job seekers: never send them through seeker onboarding
    // (Login.vue routes every un-onboarded profile straight to /onboarding).
    if (await partnerPortalAPI.isPartnerStaff()) {
      return '/partner'
    }
    if (targetPath !== '/onboarding') {
      return '/onboarding'
    }
    return true
  }

  // If onboarding is complete, prevent access back to `/onboarding`
  if (targetPath === '/onboarding') {
    return '/dashboard'
  }

  // TEMP (Free tier removed): onboarded users with no trial/active subscription and no
  // admin-granted trial seat must pick Core/Premium (7-day card trial) before using the
  // app. Admin routes are exempt so admins aren't locked out of their own tooling.
  // Revert this block + the /choose-plan route + ChoosePlan.vue to restore the Free tier.
  if (userProfile && !targetPath.startsWith('/admin')) {
    const gatedOut =
      !userProfile.trial_grant_id &&
      !userProfile.org_account_id &&
      !(await subscriptionAPI.hasActiveOrTrialSubscription(userProfile.id)).data
    if (gatedOut && targetPath !== '/choose-plan') {
      // University staff without a plan of their own aren't here to buy one: send them
      // to their partner dashboard (covers staff who already had an onboarded account).
      if (await partnerPortalAPI.isPartnerStaff()) {
        return '/partner'
      }
      return '/choose-plan'
    }
    if (!gatedOut && targetPath === '/choose-plan') {
      return '/dashboard'
    }
  }

  // Admin routes require the user to have appropriate admin roles. Partner dashboard is
  // the one admin route with a dynamic segment (/admin/partner-dashboard/:leadId), so it
  // can't live in the flat adminPaths list above; matched by prefix instead, same as the
  // public /trial/:code handling further up.
  if (adminPaths.includes(targetPath) || targetPath.startsWith('/admin/partner-dashboard/')) {
    const [isAdmin, isSuperAdmin] = await Promise.all([
      profileAPI.hasRole('admin'),
      profileAPI.hasRole('super_admin'),
    ])

    // Admin Management and Job processor are restricted to super_admin only.
    if (targetPath === '/admin/admin-management') {
      if (!isSuperAdmin) {
        return '/dashboard'
      }
    } else if (!isAdmin && !isSuperAdmin) {
      return '/dashboard'
    }
  }

  return true
})

export default router

