export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      accepted_marketing_wordings: {
        Row: {
          accepted_at: string
          note: string | null
          wording_version: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          note?: string | null
          wording_version: string
        }
        Update: {
          accepted_at?: string
          note?: string | null
          wording_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "accepted_marketing_wordings_wording_version_fkey"
            columns: ["wording_version"]
            isOneToOne: true
            referencedRelation: "consent_wordings"
            referencedColumns: ["version"]
          },
        ]
      }
      ambassador_applications: {
        Row: {
          ambassador_type: string
          audience_size: number | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          email: string
          id: string
          links: string[]
          name: string
          status: string
          why: string | null
        }
        ComputedFields: never
        Insert: {
          ambassador_type: string
          audience_size?: number | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          email: string
          id?: string
          links?: string[]
          name: string
          status?: string
          why?: string | null
        }
        Update: {
          ambassador_type?: string
          audience_size?: number | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          email?: string
          id?: string
          links?: string[]
          name?: string
          status?: string
          why?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ambassador_applications_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ambassadors: {
        Row: {
          ambassador_type: string
          application_id: string | null
          approved_by: string | null
          created_at: string
          email: string
          email_key: string
          id: string
          name: string
          profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          ambassador_type: string
          application_id?: string | null
          approved_by?: string | null
          created_at?: string
          email: string
          email_key: string
          id?: string
          name: string
          profile_id?: string | null
        }
        Update: {
          ambassador_type?: string
          application_id?: string | null
          approved_by?: string | null
          created_at?: string
          email?: string
          email_key?: string
          id?: string
          name?: string
          profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ambassadors_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "ambassador_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ambassadors_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ambassadors_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      apollo_limits: {
        Row: {
          credit_limit: number
          id: string
          name: string
          updated_at: string
          usage: number
        }
        ComputedFields: never
        Insert: {
          credit_limit?: number
          id?: string
          name: string
          updated_at?: string
          usage?: number
        }
        Update: {
          credit_limit?: number
          id?: string
          name?: string
          updated_at?: string
          usage?: number
        }
        Relationships: []
      }
      bd_leads: {
        Row: {
          company_name: string | null
          created_at: string
          id: number
          linkedin_url: string | null
          status: Database["public"]["Enums"]["bd_leads_status"] | null
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          id?: number
          linkedin_url?: string | null
          status?: Database["public"]["Enums"]["bd_leads_status"] | null
        }
        Update: {
          company_name?: string | null
          created_at?: string
          id?: number
          linkedin_url?: string | null
          status?: Database["public"]["Enums"]["bd_leads_status"] | null
        }
        Relationships: []
      }
      call_extractions: {
        Row: {
          buying_intent: string | null
          call_id: string
          confidence_score: number | null
          created_at: string
          goals: string[]
          id: string
          input_kind: string | null
          model: string | null
          needs: string[]
          next_steps: string[]
          objection: string | null
          pain_point: string | null
          preferences: string[]
          promised_follow_up: string | null
          prompt_version: string | null
          recommended_next_action: string | null
          sponsorship_context: string | null
          suggested_disposition: string | null
          target_role: string | null
          timing: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buying_intent?: string | null
          call_id: string
          confidence_score?: number | null
          created_at?: string
          goals?: string[]
          id?: string
          input_kind?: string | null
          model?: string | null
          needs?: string[]
          next_steps?: string[]
          objection?: string | null
          pain_point?: string | null
          preferences?: string[]
          promised_follow_up?: string | null
          prompt_version?: string | null
          recommended_next_action?: string | null
          sponsorship_context?: string | null
          suggested_disposition?: string | null
          target_role?: string | null
          timing?: string | null
          updated_at?: string
        }
        Update: {
          buying_intent?: string | null
          call_id?: string
          confidence_score?: number | null
          created_at?: string
          goals?: string[]
          id?: string
          input_kind?: string | null
          model?: string | null
          needs?: string[]
          next_steps?: string[]
          objection?: string | null
          pain_point?: string | null
          preferences?: string[]
          promised_follow_up?: string | null
          prompt_version?: string | null
          recommended_next_action?: string | null
          sponsorship_context?: string | null
          suggested_disposition?: string | null
          target_role?: string | null
          timing?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_extractions_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: true
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
        ]
      }
      call_followup_drafts: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          body: string
          call_id: string
          created_at: string
          email_event_id: string | null
          id: string
          last_error: string | null
          status: string
          subject: string
          used_fallback: boolean
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          body: string
          call_id: string
          created_at?: string
          email_event_id?: string | null
          id?: string
          last_error?: string | null
          status?: string
          subject: string
          used_fallback?: boolean
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          body?: string
          call_id?: string
          created_at?: string
          email_event_id?: string | null
          id?: string
          last_error?: string | null
          status?: string
          subject?: string
          used_fallback?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "call_followup_drafts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_followup_drafts_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: true
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
        ]
      }
      call_transcripts: {
        Row: {
          body: string
          call_id: string
          created_at: string
          expires_at: string
          id: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          body: string
          call_id: string
          created_at?: string
          expires_at?: string
          id?: string
          kind: string
        }
        Update: {
          body?: string
          call_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "call_transcripts_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: true
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
        ]
      }
      calls: {
        Row: {
          consent_reason: string | null
          counterpart_phone: string | null
          created_at: string
          direction: string | null
          disposition: string | null
          duration_seconds: number | null
          has_recording: boolean
          id: string
          institutional_lead_id: string | null
          logged_by: string | null
          occurred_at: string
          profile_id: string | null
          prospect_id: string | null
          recording_consent: boolean | null
          recording_reference: string | null
          result: string | null
          ringcentral_call_id: string | null
          ringcentral_extension_id: string | null
          source: string
          status: string
          transcript_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consent_reason?: string | null
          counterpart_phone?: string | null
          created_at?: string
          direction?: string | null
          disposition?: string | null
          duration_seconds?: number | null
          has_recording?: boolean
          id?: string
          institutional_lead_id?: string | null
          logged_by?: string | null
          occurred_at?: string
          profile_id?: string | null
          prospect_id?: string | null
          recording_consent?: boolean | null
          recording_reference?: string | null
          result?: string | null
          ringcentral_call_id?: string | null
          ringcentral_extension_id?: string | null
          source?: string
          status?: string
          transcript_status?: string
          updated_at?: string
        }
        Update: {
          consent_reason?: string | null
          counterpart_phone?: string | null
          created_at?: string
          direction?: string | null
          disposition?: string | null
          duration_seconds?: number | null
          has_recording?: boolean
          id?: string
          institutional_lead_id?: string | null
          logged_by?: string | null
          occurred_at?: string
          profile_id?: string | null
          prospect_id?: string | null
          recording_consent?: boolean | null
          recording_reference?: string | null
          result?: string | null
          ringcentral_call_id?: string | null
          ringcentral_extension_id?: string | null
          source?: string
          status?: string
          transcript_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calls_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_logged_by_fkey"
            columns: ["logged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "calls_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_attempts: {
        Row: {
          completed_at: string | null
          created_at: string
          id: string
          profile_id: string
          status: string
          stripe_checkout_session_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          id?: string
          profile_id: string
          status?: string
          stripe_checkout_session_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          id?: string
          profile_id?: string
          status?: string
          stripe_checkout_session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_attempts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_apollo_cache: {
        Row: {
          apollo_organization_id: string
          cache_key: string
          company_name: string
          expires_at: string
          location_region: string | null
          primary_domain: string | null
          resolved_at: string
        }
        ComputedFields: never
        Insert: {
          apollo_organization_id: string
          cache_key: string
          company_name: string
          expires_at: string
          location_region?: string | null
          primary_domain?: string | null
          resolved_at?: string
        }
        Update: {
          apollo_organization_id?: string
          cache_key?: string
          company_name?: string
          expires_at?: string
          location_region?: string | null
          primary_domain?: string | null
          resolved_at?: string
        }
        Relationships: []
      }
      company_apollo_search_miss: {
        Row: {
          cache_key: string
          expires_at: string
          reason: string
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          expires_at: string
          reason?: string
          recorded_at?: string
        }
        Update: {
          cache_key?: string
          expires_at?: string
          reason?: string
          recorded_at?: string
        }
        Relationships: []
      }
      consent_records: {
        Row: {
          captured_at: string
          channel: string
          email_normalized: string
          granted: boolean
          id: number
          landing_path: string | null
          profile_id: string | null
          prospect_id: string | null
          purpose: string
          source: string
          utm_campaign: string | null
          utm_source: string | null
          wording_version: string | null
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          channel: string
          email_normalized: string
          granted: boolean
          id?: never
          landing_path?: string | null
          profile_id?: string | null
          prospect_id?: string | null
          purpose: string
          source: string
          utm_campaign?: string | null
          utm_source?: string | null
          wording_version?: string | null
        }
        Update: {
          captured_at?: string
          channel?: string
          email_normalized?: string
          granted?: boolean
          id?: never
          landing_path?: string | null
          profile_id?: string | null
          prospect_id?: string | null
          purpose?: string
          source?: string
          utm_campaign?: string | null
          utm_source?: string | null
          wording_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consent_records_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_records_wording_version_fkey"
            columns: ["wording_version"]
            isOneToOne: false
            referencedRelation: "consent_wordings"
            referencedColumns: ["version"]
          },
        ]
      }
      consent_wordings: {
        Row: {
          channel: string
          effective_at: string
          purpose: string
          text: string
          version: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          effective_at?: string
          purpose: string
          text: string
          version: string
        }
        Update: {
          channel?: string
          effective_at?: string
          purpose?: string
          text?: string
          version?: string
        }
        Relationships: []
      }
      dashboard_banner: {
        Row: {
          ends_at: string | null
          id: number
          message: string
          starts_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ends_at?: string | null
          id?: number
          message?: string
          starts_at?: string | null
          updated_at?: string
        }
        Update: {
          ends_at?: string | null
          id?: number
          message?: string
          starts_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      email_events: {
        Row: {
          bounced_at: string | null
          campaign: string | null
          complained_at: string | null
          delivered_at: string | null
          error_message: string | null
          id: string
          institutional_lead_id: string | null
          payload: Json | null
          profile_id: string | null
          prospect_id: string | null
          provider_message_id: string | null
          sent_at: string
          sequence_stage: number | null
          status: Database["public"]["Enums"]["email_event_status"]
          subject: string | null
          template_key: string | null
          to_email_normalized: string | null
          type: Database["public"]["Enums"]["email_event_type"]
          variant: string | null
        }
        ComputedFields: never
        Insert: {
          bounced_at?: string | null
          campaign?: string | null
          complained_at?: string | null
          delivered_at?: string | null
          error_message?: string | null
          id?: string
          institutional_lead_id?: string | null
          payload?: Json | null
          profile_id?: string | null
          prospect_id?: string | null
          provider_message_id?: string | null
          sent_at?: string
          sequence_stage?: number | null
          status: Database["public"]["Enums"]["email_event_status"]
          subject?: string | null
          template_key?: string | null
          to_email_normalized?: string | null
          type: Database["public"]["Enums"]["email_event_type"]
          variant?: string | null
        }
        Update: {
          bounced_at?: string | null
          campaign?: string | null
          complained_at?: string | null
          delivered_at?: string | null
          error_message?: string | null
          id?: string
          institutional_lead_id?: string | null
          payload?: Json | null
          profile_id?: string | null
          prospect_id?: string | null
          provider_message_id?: string | null
          sent_at?: string
          sequence_stage?: number | null
          status?: Database["public"]["Enums"]["email_event_status"]
          subject?: string | null
          template_key?: string | null
          to_email_normalized?: string | null
          type?: Database["public"]["Enums"]["email_event_type"]
          variant?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_events_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_events_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_events_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "email_events_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_accounts: {
        Row: {
          auth_user_id: string
          company_name: string
          created_at: string
          id: string
          matched_employer_id: string | null
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          verification_status: string
          work_email: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          company_name: string
          created_at?: string
          id?: string
          matched_employer_id?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          verification_status?: string
          work_email: string
        }
        Update: {
          auth_user_id?: string
          company_name?: string
          created_at?: string
          id?: string
          matched_employer_id?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          verification_status?: string
          work_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "employer_accounts_matched_employer_id_fkey"
            columns: ["matched_employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employer_accounts_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_daily_usage: {
        Row: {
          employer_account_id: string
          reveal_count: number
          search_count: number
          usage_date: string
        }
        ComputedFields: never
        Insert: {
          employer_account_id: string
          reveal_count?: number
          search_count?: number
          usage_date: string
        }
        Update: {
          employer_account_id?: string
          reveal_count?: number
          search_count?: number
          usage_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "employer_daily_usage_employer_account_id_fkey"
            columns: ["employer_account_id"]
            isOneToOne: false
            referencedRelation: "employer_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_name_aliases: {
        Row: {
          created_at: string
          employer_fein: string | null
          employer_id: string
          id: string
          normalized_name: string
          raw_name: string
          source: string
          source_fiscal_year: number | null
          tax_id_last4: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          employer_fein?: string | null
          employer_id: string
          id?: string
          normalized_name: string
          raw_name: string
          source: string
          source_fiscal_year?: number | null
          tax_id_last4?: string | null
        }
        Update: {
          created_at?: string
          employer_fein?: string | null
          employer_id?: string
          id?: string
          normalized_name?: string
          raw_name?: string
          source?: string
          source_fiscal_year?: number | null
          tax_id_last4?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employer_name_aliases_employer_id_fkey"
            columns: ["employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_reveal_requests: {
        Row: {
          cancelled_at: string | null
          candidate_career_level: string | null
          candidate_job_title: string | null
          candidate_preferred_locations: string[] | null
          candidate_profile_id: string
          candidate_target_role_categories: string[] | null
          candidate_years_of_experience: number | null
          created_at: string
          employer_account_id: string
          employer_company_name: string
          id: string
          outreach_draft_body: string | null
          outreach_draft_generated_at: string | null
          outreach_draft_subject: string | null
          pay_max: number | null
          pay_min: number | null
          pay_type: Database["public"]["Enums"]["pay_type"] | null
          responded_at: string | null
          revealed_email: string | null
          revealed_first_name: string | null
          revealed_last_name: string | null
          revealed_phone_number: string | null
          role_title: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          candidate_career_level?: string | null
          candidate_job_title?: string | null
          candidate_preferred_locations?: string[] | null
          candidate_profile_id: string
          candidate_target_role_categories?: string[] | null
          candidate_years_of_experience?: number | null
          created_at?: string
          employer_account_id: string
          employer_company_name: string
          id?: string
          outreach_draft_body?: string | null
          outreach_draft_generated_at?: string | null
          outreach_draft_subject?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          responded_at?: string | null
          revealed_email?: string | null
          revealed_first_name?: string | null
          revealed_last_name?: string | null
          revealed_phone_number?: string | null
          role_title?: string | null
          status?: string
        }
        Update: {
          cancelled_at?: string | null
          candidate_career_level?: string | null
          candidate_job_title?: string | null
          candidate_preferred_locations?: string[] | null
          candidate_profile_id?: string
          candidate_target_role_categories?: string[] | null
          candidate_years_of_experience?: number | null
          created_at?: string
          employer_account_id?: string
          employer_company_name?: string
          id?: string
          outreach_draft_body?: string | null
          outreach_draft_generated_at?: string | null
          outreach_draft_subject?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          responded_at?: string | null
          revealed_email?: string | null
          revealed_first_name?: string | null
          revealed_last_name?: string | null
          revealed_phone_number?: string | null
          role_title?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "employer_reveal_requests_candidate_profile_id_fkey"
            columns: ["candidate_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employer_reveal_requests_employer_account_id_fkey"
            columns: ["employer_account_id"]
            isOneToOne: false
            referencedRelation: "employer_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_search_exclusion_events: {
        Row: {
          candidate_profile_id: string
          employer_account_id: string
          id: string
          occurred_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          candidate_profile_id: string
          employer_account_id: string
          id?: string
          occurred_at?: string
          source: string
        }
        Update: {
          candidate_profile_id?: string
          employer_account_id?: string
          id?: string
          occurred_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "employer_search_exclusion_events_candidate_profile_id_fkey"
            columns: ["candidate_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employer_search_exclusion_events_employer_account_id_fkey"
            columns: ["employer_account_id"]
            isOneToOne: false
            referencedRelation: "employer_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      employer_sponsorship_scores: {
        Row: {
          algorithm_version: string | null
          computed_at: string | null
          confidence: string | null
          data_coverage: NonNullable<Json>
          employer_id: string
          fiscal_years_used: number[]
          rationale: string | null
          score: string | null
          watch_last_checked_at: string | null
          watch_last_checked_positions: number | null
          watch_last_checked_score: string | null
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string | null
          computed_at?: string | null
          confidence?: string | null
          data_coverage?: NonNullable<Json>
          employer_id: string
          fiscal_years_used?: number[]
          rationale?: string | null
          score?: string | null
          watch_last_checked_at?: string | null
          watch_last_checked_positions?: number | null
          watch_last_checked_score?: string | null
        }
        Update: {
          algorithm_version?: string | null
          computed_at?: string | null
          confidence?: string | null
          data_coverage?: NonNullable<Json>
          employer_id?: string
          fiscal_years_used?: number[]
          rationale?: string | null
          score?: string | null
          watch_last_checked_at?: string | null
          watch_last_checked_positions?: number | null
          watch_last_checked_score?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employer_sponsorship_scores_employer_id_fkey"
            columns: ["employer_id"]
            isOneToOne: true
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
        ]
      }
      employers: {
        Row: {
          canonical_name: string
          created_at: string
          domain: string | null
          excluded_from_scoring: boolean
          hq_city: string | null
          hq_state: string | null
          id: string
          normalized_name: string
          primary_naics: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          canonical_name: string
          created_at?: string
          domain?: string | null
          excluded_from_scoring?: boolean
          hq_city?: string | null
          hq_state?: string | null
          id?: string
          normalized_name: string
          primary_naics?: string | null
          updated_at?: string
        }
        Update: {
          canonical_name?: string
          created_at?: string
          domain?: string | null
          excluded_from_scoring?: boolean
          hq_city?: string | null
          hq_state?: string | null
          id?: string
          normalized_name?: string
          primary_naics?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      enriched_lead: {
        Row: {
          address: string | null
          apollo_metadata: Json | null
          description: string | null
          email: string | null
          emails: string | null
          first_name: string | null
          headline: string | null
          icypeas_meta_data: Json | null
          id: number
          job_post_row_id: number | null
          last_company_address: string | null
          last_company_description: string | null
          last_company_industry: string | null
          last_company_name: string | null
          last_company_size: string | null
          last_company_url: string | null
          last_company_website: string | null
          last_job_description: string | null
          last_job_start_date: string | null
          last_job_title: string | null
          last_name: string | null
          profile_url: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          apollo_metadata?: Json | null
          description?: string | null
          email?: string | null
          emails?: string | null
          first_name?: string | null
          headline?: string | null
          icypeas_meta_data?: Json | null
          id?: number
          job_post_row_id?: number | null
          last_company_address?: string | null
          last_company_description?: string | null
          last_company_industry?: string | null
          last_company_name?: string | null
          last_company_size?: string | null
          last_company_url?: string | null
          last_company_website?: string | null
          last_job_description?: string | null
          last_job_start_date?: string | null
          last_job_title?: string | null
          last_name?: string | null
          profile_url?: string | null
          status?: string | null
        }
        Update: {
          address?: string | null
          apollo_metadata?: Json | null
          description?: string | null
          email?: string | null
          emails?: string | null
          first_name?: string | null
          headline?: string | null
          icypeas_meta_data?: Json | null
          id?: number
          job_post_row_id?: number | null
          last_company_address?: string | null
          last_company_description?: string | null
          last_company_industry?: string | null
          last_company_name?: string | null
          last_company_size?: string | null
          last_company_url?: string | null
          last_company_website?: string | null
          last_job_description?: string | null
          last_job_start_date?: string | null
          last_job_title?: string | null
          last_name?: string | null
          profile_url?: string | null
          status?: string | null
        }
        Relationships: []
      }
      exclusion_lists: {
        Row: {
          company_name: string | null
          created_at: string
          id: number
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          id?: number
        }
        Update: {
          company_name?: string | null
          created_at?: string
          id?: number
        }
        Relationships: []
      }
      followup_sequences: {
        Row: {
          claimed_at: string | null
          created_at: string
          email_event_id: string | null
          id: string
          institutional_lead_id: string | null
          profile_id: string | null
          prospect_id: string | null
          scheduled_date: string
          sent_date: string | null
          sequence_key: string | null
          sequence_stage: number
          stop_reason: string | null
          variant: string | null
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          created_at?: string
          email_event_id?: string | null
          id?: string
          institutional_lead_id?: string | null
          profile_id?: string | null
          prospect_id?: string | null
          scheduled_date: string
          sent_date?: string | null
          sequence_key?: string | null
          sequence_stage: number
          stop_reason?: string | null
          variant?: string | null
        }
        Update: {
          claimed_at?: string | null
          created_at?: string
          email_event_id?: string | null
          id?: string
          institutional_lead_id?: string | null
          profile_id?: string | null
          prospect_id?: string | null
          scheduled_date?: string
          sent_date?: string | null
          sequence_key?: string | null
          sequence_stage?: number
          stop_reason?: string | null
          variant?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "followup_sequences_email_event_id_fkey"
            columns: ["email_event_id"]
            isOneToOne: false
            referencedRelation: "email_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_sequences_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_sequences_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "followup_sequences_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "followup_sequences_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      free_tool_runs: {
        Row: {
          completed_at: string | null
          context: Json | null
          created_at: string
          email_captured_at: string | null
          email_normalized: string | null
          id: string
          ip_hash: string
          marketing_consent: boolean
          result: Json | null
          status: string
          tool: string
          utm_campaign: string | null
          utm_source: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          context?: Json | null
          created_at?: string
          email_captured_at?: string | null
          email_normalized?: string | null
          id?: string
          ip_hash: string
          marketing_consent?: boolean
          result?: Json | null
          status?: string
          tool: string
          utm_campaign?: string | null
          utm_source?: string | null
        }
        Update: {
          completed_at?: string | null
          context?: Json | null
          created_at?: string
          email_captured_at?: string | null
          email_normalized?: string | null
          id?: string
          ip_hash?: string
          marketing_consent?: boolean
          result?: Json | null
          status?: string
          tool?: string
          utm_campaign?: string | null
          utm_source?: string | null
        }
        Relationships: []
      }
      freemium_settings: {
        Row: {
          core_daily_resume_advice: number
          employer_daily_reveal_requests: number
          employer_daily_searches: number
          id: number
          max_job_searches: number
          max_premium_insights: number
          max_resume_advice: number
          premium_daily_insights: number
          premium_daily_resume_advice: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          core_daily_resume_advice?: number
          employer_daily_reveal_requests?: number
          employer_daily_searches?: number
          id?: number
          max_job_searches?: number
          max_premium_insights?: number
          max_resume_advice?: number
          premium_daily_insights?: number
          premium_daily_resume_advice?: number
          updated_at?: string
        }
        Update: {
          core_daily_resume_advice?: number
          employer_daily_reveal_requests?: number
          employer_daily_searches?: number
          id?: number
          max_job_searches?: number
          max_premium_insights?: number
          max_resume_advice?: number
          premium_daily_insights?: number
          premium_daily_resume_advice?: number
          updated_at?: string
        }
        Relationships: []
      }
      freemium_usage: {
        Row: {
          created_at: string
          job_searches_used: number
          premium_insights_used: number
          profile_id: string
          resume_advice_used: number
          selected_tier_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          job_searches_used?: number
          premium_insights_used?: number
          profile_id: string
          resume_advice_used?: number
          selected_tier_key: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          job_searches_used?: number
          premium_insights_used?: number
          profile_id?: string
          resume_advice_used?: number
          selected_tier_key?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "freemium_usage_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      growth_settings: {
        Row: {
          default_reply_owner: string | null
          hide_closed_jobs: boolean
          id: number
          job_alerts_auto_send: boolean
          job_alerts_max_per_run: number
          outreach_auto_send: boolean
          outreach_max_per_run: number
          recovery_auto_send: boolean
          recovery_max_sends_per_run: number
          recovery_offers: NonNullable<Json>
          referral_reward_amounts: NonNullable<Json>
          ringcentral_sync_interval_hours: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          default_reply_owner?: string | null
          hide_closed_jobs?: boolean
          id?: number
          job_alerts_auto_send?: boolean
          job_alerts_max_per_run?: number
          outreach_auto_send?: boolean
          outreach_max_per_run?: number
          recovery_auto_send?: boolean
          recovery_max_sends_per_run?: number
          recovery_offers?: NonNullable<Json>
          referral_reward_amounts?: NonNullable<Json>
          ringcentral_sync_interval_hours?: number
          updated_at?: string
        }
        Update: {
          default_reply_owner?: string | null
          hide_closed_jobs?: boolean
          id?: number
          job_alerts_auto_send?: boolean
          job_alerts_max_per_run?: number
          outreach_auto_send?: boolean
          outreach_max_per_run?: number
          recovery_auto_send?: boolean
          recovery_max_sends_per_run?: number
          recovery_offers?: NonNullable<Json>
          referral_reward_amounts?: NonNullable<Json>
          ringcentral_sync_interval_hours?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "growth_settings_default_reply_owner_fkey"
            columns: ["default_reply_owner"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      institutional_lead_stage_events: {
        Row: {
          changed_by: string | null
          created_at: string
          from_stage: string | null
          id: number
          lead_id: string
          lost_reason: string | null
          note: string | null
          source: string
          to_stage: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          from_stage?: string | null
          id?: never
          lead_id: string
          lost_reason?: string | null
          note?: string | null
          source: string
          to_stage: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          from_stage?: string | null
          id?: never
          lead_id?: string
          lost_reason?: string | null
          note?: string | null
          source?: string
          to_stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "institutional_lead_stage_events_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "institutional_lead_stage_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      institutional_leads: {
        Row: {
          campaign: string | null
          category: string
          city: string | null
          contact_email: string | null
          created_at: string
          decision_maker_name: string | null
          decision_maker_title: string | null
          email_domains: string[]
          estimated_seats: number | null
          id: string
          last_send_attempted_at: string | null
          last_send_error: string | null
          lead_score: number | null
          lost_reason: string | null
          next_action: string | null
          opportunity_score: number | null
          opportunity_score_base: number | null
          opportunity_value: number | null
          organization_name: string
          ownership: string | null
          phone: string | null
          provider_message_id: string | null
          recommended_package: string | null
          reply_class: string | null
          scorecard_id: string | null
          seats_full_notified_at: string | null
          signals: Json | null
          source: string
          sponsor_employer_id: string | null
          sponsor_evidence: Json | null
          sponsor_score_boost: number
          stage: string
          stage_changed_at: string
          state: string | null
          status: string
          student_size: number | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          campaign?: string | null
          category?: string
          city?: string | null
          contact_email?: string | null
          created_at?: string
          decision_maker_name?: string | null
          decision_maker_title?: string | null
          email_domains?: string[]
          estimated_seats?: number | null
          id?: string
          last_send_attempted_at?: string | null
          last_send_error?: string | null
          lead_score?: number | null
          lost_reason?: string | null
          next_action?: string | null
          opportunity_score?: number | null
          opportunity_score_base?: number | null
          opportunity_value?: number | null
          organization_name: string
          ownership?: string | null
          phone?: string | null
          provider_message_id?: string | null
          recommended_package?: string | null
          reply_class?: string | null
          scorecard_id?: string | null
          seats_full_notified_at?: string | null
          signals?: Json | null
          source?: string
          sponsor_employer_id?: string | null
          sponsor_evidence?: Json | null
          sponsor_score_boost?: number
          stage?: string
          stage_changed_at?: string
          state?: string | null
          status?: string
          student_size?: number | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          campaign?: string | null
          category?: string
          city?: string | null
          contact_email?: string | null
          created_at?: string
          decision_maker_name?: string | null
          decision_maker_title?: string | null
          email_domains?: string[]
          estimated_seats?: number | null
          id?: string
          last_send_attempted_at?: string | null
          last_send_error?: string | null
          lead_score?: number | null
          lost_reason?: string | null
          next_action?: string | null
          opportunity_score?: number | null
          opportunity_score_base?: number | null
          opportunity_value?: number | null
          organization_name?: string
          ownership?: string | null
          phone?: string | null
          provider_message_id?: string | null
          recommended_package?: string | null
          reply_class?: string | null
          scorecard_id?: string | null
          seats_full_notified_at?: string | null
          signals?: Json | null
          source?: string
          sponsor_employer_id?: string | null
          sponsor_evidence?: Json | null
          sponsor_score_boost?: number
          stage?: string
          stage_changed_at?: string
          state?: string | null
          status?: string
          student_size?: number | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "institutional_leads_sponsor_employer_id_fkey"
            columns: ["sponsor_employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
        ]
      }
      interview_practice_daily_usage: {
        Row: {
          count: number
          profile_id: string
          usage_date: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          profile_id: string
          usage_date: string
        }
        Update: {
          count?: number
          profile_id?: string
          usage_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "interview_practice_daily_usage_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      interview_sessions: {
        Row: {
          created_at: string
          id: string
          job_match_id: string
          profile_id: string
          resume_text: string | null
          transcript: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job_match_id: string
          profile_id: string
          resume_text?: string | null
          transcript?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          job_match_id?: string
          profile_id?: string
          resume_text?: string | null
          transcript?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "interview_sessions_job_match_id_fkey"
            columns: ["job_match_id"]
            isOneToOne: false
            referencedRelation: "job_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interview_sessions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_alert_sent_jobs: {
        Row: {
          job_id: string
          sent_at: string
          shortlist_id: string | null
          subscription_id: string
        }
        ComputedFields: never
        Insert: {
          job_id: string
          sent_at?: string
          shortlist_id?: string | null
          subscription_id: string
        }
        Update: {
          job_id?: string
          sent_at?: string
          shortlist_id?: string | null
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_alert_sent_jobs_shortlist_id_fkey"
            columns: ["shortlist_id"]
            isOneToOne: false
            referencedRelation: "prospect_shortlists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_alert_sent_jobs_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "job_alert_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      job_alert_signup_attempts: {
        Row: {
          created_at: string
          email_normalized: string
          id: number
          ip_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_normalized: string
          id?: never
          ip_hash: string
        }
        Update: {
          created_at?: string
          email_normalized?: string
          id?: never
          ip_hash?: string
        }
        Relationships: []
      }
      job_alert_subscriptions: {
        Row: {
          confirm_sent_at: string | null
          confirm_token_hash: string | null
          confirmed_at: string | null
          created_at: string
          email_normalized: string
          experience_level: Database["public"]["Enums"]["career_level"]
          frequency: string
          id: string
          landing_path: string | null
          last_sent_at: string | null
          locations: string[]
          profile_id: string | null
          remote: boolean
          role: string
          source: string
          status: string
          unsubscribed_at: string | null
          updated_at: string
          utm_campaign: string | null
          utm_medium: string | null
          utm_source: string | null
        }
        ComputedFields: never
        Insert: {
          confirm_sent_at?: string | null
          confirm_token_hash?: string | null
          confirmed_at?: string | null
          created_at?: string
          email_normalized: string
          experience_level: Database["public"]["Enums"]["career_level"]
          frequency: string
          id?: string
          landing_path?: string | null
          last_sent_at?: string | null
          locations?: string[]
          profile_id?: string | null
          remote?: boolean
          role: string
          source?: string
          status?: string
          unsubscribed_at?: string | null
          updated_at?: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Update: {
          confirm_sent_at?: string | null
          confirm_token_hash?: string | null
          confirmed_at?: string | null
          created_at?: string
          email_normalized?: string
          experience_level?: Database["public"]["Enums"]["career_level"]
          frequency?: string
          id?: string
          landing_path?: string | null
          last_sent_at?: string | null
          locations?: string[]
          profile_id?: string | null
          remote?: boolean
          role?: string
          source?: string
          status?: string
          unsubscribed_at?: string | null
          updated_at?: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_alert_subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_applications: {
        Row: {
          applied_at: string | null
          apply_link: string | null
          company_name: string | null
          created_at: string
          id: string
          job_id: string | null
          job_title: string | null
          location: string | null
          match_id: string
          notes: string | null
          pay_max: number | null
          pay_min: number | null
          pay_type: Database["public"]["Enums"]["pay_type"] | null
          profile_id: string
          status: Database["public"]["Enums"]["application_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          apply_link?: string | null
          company_name?: string | null
          created_at?: string
          id?: string
          job_id?: string | null
          job_title?: string | null
          location?: string | null
          match_id: string
          notes?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          profile_id: string
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
        }
        Update: {
          applied_at?: string | null
          apply_link?: string | null
          company_name?: string | null
          created_at?: string
          id?: string
          job_id?: string | null
          job_title?: string | null
          location?: string | null
          match_id?: string
          notes?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          profile_id?: string
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_applications_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "job_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_demand_signal: {
        Row: {
          current_count: number | null
          growth_rate: number | null
          last_calculated: string | null
          location_slug: string
          prior_count: number | null
          rank: number | null
          role_slug: string
        }
        ComputedFields: never
        Insert: {
          current_count?: number | null
          growth_rate?: number | null
          last_calculated?: string | null
          location_slug: string
          prior_count?: number | null
          rank?: number | null
          role_slug: string
        }
        Update: {
          current_count?: number | null
          growth_rate?: number | null
          last_calculated?: string | null
          location_slug?: string
          prior_count?: number | null
          rank?: number | null
          role_slug?: string
        }
        Relationships: []
      }
      job_demand_weekly_counts: {
        Row: {
          job_count: number | null
          location_slug: string
          role_slug: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          job_count?: number | null
          location_slug: string
          role_slug: string
          week_start: string
        }
        Update: {
          job_count?: number | null
          location_slug?: string
          role_slug?: string
          week_start?: string
        }
        Relationships: []
      }
      job_hiring_contacts: {
        Row: {
          company_summary: Json | null
          completed_at: string | null
          contacts: Json | null
          created_at: string
          daily_usage_date: string | null
          error_code: string | null
          id: string
          job_match_id: string
          org_disambiguation_options: Json | null
          profile_id: string
          status: Database["public"]["Enums"]["job_hiring_contacts_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_summary?: Json | null
          completed_at?: string | null
          contacts?: Json | null
          created_at?: string
          daily_usage_date?: string | null
          error_code?: string | null
          id?: string
          job_match_id: string
          org_disambiguation_options?: Json | null
          profile_id: string
          status?: Database["public"]["Enums"]["job_hiring_contacts_status"]
          updated_at?: string
        }
        Update: {
          company_summary?: Json | null
          completed_at?: string | null
          contacts?: Json | null
          created_at?: string
          daily_usage_date?: string | null
          error_code?: string | null
          id?: string
          job_match_id?: string
          org_disambiguation_options?: Json | null
          profile_id?: string
          status?: Database["public"]["Enums"]["job_hiring_contacts_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_hiring_contacts_job_match_id_fkey"
            columns: ["job_match_id"]
            isOneToOne: false
            referencedRelation: "job_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_hiring_contacts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_hopper_live: {
        Row: {
          ai_job_briefing: string
          apply_link: string | null
          closed_at: string | null
          company_domain: string | null
          company_name: string
          created_at: string | null
          description: string | null
          employee_count: number | null
          employment_types: string[] | null
          id: string
          is_remote: boolean
          job_title: string
          location: string | null
          pay_max: number | null
          pay_min: number | null
          pay_type: Database["public"]["Enums"]["pay_type"] | null
          posted_date: string | null
          role_category: Database["public"]["Enums"]["role_category"]
          schedules: string[] | null
          sponsorship_likelihood: Database["public"]["Enums"]["sponsorship_likelihood"]
          subscription_tier: string
        }
        ComputedFields: never
        Insert: {
          ai_job_briefing: string
          apply_link?: string | null
          closed_at?: string | null
          company_domain?: string | null
          company_name: string
          created_at?: string | null
          description?: string | null
          employee_count?: number | null
          employment_types?: string[] | null
          id?: string
          is_remote?: boolean
          job_title: string
          location?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          posted_date?: string | null
          role_category: Database["public"]["Enums"]["role_category"]
          schedules?: string[] | null
          sponsorship_likelihood?: Database["public"]["Enums"]["sponsorship_likelihood"]
          subscription_tier: string
        }
        Update: {
          ai_job_briefing?: string
          apply_link?: string | null
          closed_at?: string | null
          company_domain?: string | null
          company_name?: string
          created_at?: string | null
          description?: string | null
          employee_count?: number | null
          employment_types?: string[] | null
          id?: string
          is_remote?: boolean
          job_title?: string
          location?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          posted_date?: string | null
          role_category?: Database["public"]["Enums"]["role_category"]
          schedules?: string[] | null
          sponsorship_likelihood?: Database["public"]["Enums"]["sponsorship_likelihood"]
          subscription_tier?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_hopper_live_subscription_tier_fkey"
            columns: ["subscription_tier"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["key"]
          },
        ]
      }
      job_matches: {
        Row: {
          created_at: string
          id: string
          job_id: string
          profile_id: string
          score: number | null
          skills_gap: Json | null
          skills_gap_generated_at: string | null
          why_fit_bullets: Json | null
          why_fit_generated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job_id: string
          profile_id: string
          score?: number | null
          skills_gap?: Json | null
          skills_gap_generated_at?: string | null
          why_fit_bullets?: Json | null
          why_fit_generated_at?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          job_id?: string
          profile_id?: string
          score?: number | null
          skills_gap?: Json | null
          skills_gap_generated_at?: string | null
          why_fit_bullets?: Json | null
          why_fit_generated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_matches_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_hopper_live"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_matches_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_processor_flags: {
        Row: {
          apollo_credits_exhausted: boolean
          id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          apollo_credits_exhausted?: boolean
          id: number
          updated_at?: string
        }
        Update: {
          apollo_credits_exhausted?: boolean
          id?: number
          updated_at?: string
        }
        Relationships: []
      }
      job_processor_runs: {
        Row: {
          counts: NonNullable<Json>
          created_at: string
          error_message: string | null
          finished_at: string | null
          id: string
          options: NonNullable<Json>
          started_at: string | null
          status: Database["public"]["Enums"]["job_processor_run_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          counts?: NonNullable<Json>
          created_at?: string
          error_message?: string | null
          finished_at?: string | null
          id?: string
          options?: NonNullable<Json>
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_processor_run_status"]
          updated_at?: string
        }
        Update: {
          counts?: NonNullable<Json>
          created_at?: string
          error_message?: string | null
          finished_at?: string | null
          id?: string
          options?: NonNullable<Json>
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_processor_run_status"]
          updated_at?: string
        }
        Relationships: []
      }
      job_vacancy_checks: {
        Row: {
          checked_at: string
          host: string | null
          http_status: number | null
          id: number
          job_id: string
          method: string
          status: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          host?: string | null
          http_status?: number | null
          id?: never
          job_id: string
          method: string
          status: string
        }
        Update: {
          checked_at?: string
          host?: string | null
          http_status?: number | null
          id?: never
          job_id?: string
          method?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_vacancy_checks_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "job_hopper_live"
            referencedColumns: ["id"]
          },
        ]
      }
      landing_event_hits: {
        Row: {
          created_at: string
          ip_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ip_hash: string
        }
        Update: {
          created_at?: string
          ip_hash?: string
        }
        Relationships: []
      }
      landing_events: {
        Row: {
          created_at: string
          event: string
          id: number
          page: string
          tj_click_id: string | null
          user_agent_short: string | null
          utm_campaign: string | null
          utm_content: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: never
          page: string
          tj_click_id?: string | null
          user_agent_short?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
        }
        Update: {
          created_at?: string
          event?: string
          id?: never
          page?: string
          tj_click_id?: string | null
          user_agent_short?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
        }
        Relationships: []
      }
      lca_filings: {
        Row: {
          case_number: string
          case_status: string | null
          created_at: string
          decision_date: string | null
          employer_fein: string | null
          employer_id: string | null
          employer_name_raw: string
          fiscal_year: number
          id: string
          job_title: string | null
          prevailing_wage: number | null
          received_date: string | null
          soc_code: string | null
          soc_title: string | null
          source_file: string
          total_worker_positions: number | null
          visa_class: string | null
          wage_from: number | null
          wage_to: number | null
          wage_unit: string | null
          worksite_city: string | null
          worksite_postal_code: string | null
          worksite_state: string | null
        }
        ComputedFields: never
        Insert: {
          case_number: string
          case_status?: string | null
          created_at?: string
          decision_date?: string | null
          employer_fein?: string | null
          employer_id?: string | null
          employer_name_raw: string
          fiscal_year: number
          id?: string
          job_title?: string | null
          prevailing_wage?: number | null
          received_date?: string | null
          soc_code?: string | null
          soc_title?: string | null
          source_file: string
          total_worker_positions?: number | null
          visa_class?: string | null
          wage_from?: number | null
          wage_to?: number | null
          wage_unit?: string | null
          worksite_city?: string | null
          worksite_postal_code?: string | null
          worksite_state?: string | null
        }
        Update: {
          case_number?: string
          case_status?: string | null
          created_at?: string
          decision_date?: string | null
          employer_fein?: string | null
          employer_id?: string | null
          employer_name_raw?: string
          fiscal_year?: number
          id?: string
          job_title?: string | null
          prevailing_wage?: number | null
          received_date?: string | null
          soc_code?: string | null
          soc_title?: string | null
          source_file?: string
          total_worker_positions?: number | null
          visa_class?: string | null
          wage_from?: number | null
          wage_to?: number | null
          wage_unit?: string | null
          worksite_city?: string | null
          worksite_postal_code?: string | null
          worksite_state?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lca_filings_employer_id_fkey"
            columns: ["employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_scores: {
        Row: {
          computed_at: string
          explanation: string | null
          id: string
          institutional_lead_id: string | null
          intent_score: number
          profile_id: string | null
          prospect_id: string | null
          scoring_factors: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          explanation?: string | null
          id?: string
          institutional_lead_id?: string | null
          intent_score: number
          profile_id?: string | null
          prospect_id?: string | null
          scoring_factors?: NonNullable<Json>
        }
        Update: {
          computed_at?: string
          explanation?: string | null
          id?: string
          institutional_lead_id?: string | null
          intent_score?: number
          profile_id?: string | null
          prospect_id?: string | null
          scoring_factors?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "lead_scores_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_scores_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_scores_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "lead_scores_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      match_synonyms: {
        Row: {
          aliases: string[]
          canonical: string
          created_at: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          canonical: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          aliases?: string[]
          canonical?: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      matching_algorithm_config: {
        Row: {
          active: boolean
          archived: boolean
          cat_weight_filter_matches: number
          cat_weight_location: number
          cat_weight_pay: number
          cat_weight_phrase: number
          cat_weight_recency: number
          created_at: string
          id: string
          loc_band_beyond_100: number
          loc_band_d0_10: number
          loc_band_d10_25: number
          loc_band_d25_50: number
          loc_band_d50_100: number
          loc_relocation_gate_enabled: boolean
          loc_remote_as_perfect: boolean
          loc_same_metro_quality: number
          loc_same_state_quality: number
          name: string
          pay_above_range_quality: number
          pay_hard_floor_enabled: boolean
          pay_hard_floor_fraction: number
          pay_missing_salary_quality: number
          pay_near_range_quality: number
          pay_over_tolerance_fraction: number
          pay_under_tolerance_fraction: number
          phrase_gate_require_primary_or_industry: boolean
          phrase_surface_weight_briefing: number
          phrase_surface_weight_description: number
          phrase_surface_weight_title: number
          phrase_tier_factor_industry: number
          phrase_tier_factor_primary: number
          phrase_tier_factor_secondary: number
          recency_max_age_days: number
          threshold_min_total_score: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          archived?: boolean
          cat_weight_filter_matches?: number
          cat_weight_location: number
          cat_weight_pay: number
          cat_weight_phrase: number
          cat_weight_recency: number
          created_at?: string
          id?: string
          loc_band_beyond_100: number
          loc_band_d0_10: number
          loc_band_d10_25: number
          loc_band_d25_50: number
          loc_band_d50_100: number
          loc_relocation_gate_enabled: boolean
          loc_remote_as_perfect: boolean
          loc_same_metro_quality: number
          loc_same_state_quality: number
          name: string
          pay_above_range_quality: number
          pay_hard_floor_enabled: boolean
          pay_hard_floor_fraction: number
          pay_missing_salary_quality: number
          pay_near_range_quality: number
          pay_over_tolerance_fraction: number
          pay_under_tolerance_fraction: number
          phrase_gate_require_primary_or_industry: boolean
          phrase_surface_weight_briefing: number
          phrase_surface_weight_description: number
          phrase_surface_weight_title: number
          phrase_tier_factor_industry: number
          phrase_tier_factor_primary: number
          phrase_tier_factor_secondary: number
          recency_max_age_days: number
          threshold_min_total_score: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          archived?: boolean
          cat_weight_filter_matches?: number
          cat_weight_location?: number
          cat_weight_pay?: number
          cat_weight_phrase?: number
          cat_weight_recency?: number
          created_at?: string
          id?: string
          loc_band_beyond_100?: number
          loc_band_d0_10?: number
          loc_band_d10_25?: number
          loc_band_d25_50?: number
          loc_band_d50_100?: number
          loc_relocation_gate_enabled?: boolean
          loc_remote_as_perfect?: boolean
          loc_same_metro_quality?: number
          loc_same_state_quality?: number
          name?: string
          pay_above_range_quality?: number
          pay_hard_floor_enabled?: boolean
          pay_hard_floor_fraction?: number
          pay_missing_salary_quality?: number
          pay_near_range_quality?: number
          pay_over_tolerance_fraction?: number
          pay_under_tolerance_fraction?: number
          phrase_gate_require_primary_or_industry?: boolean
          phrase_surface_weight_briefing?: number
          phrase_surface_weight_description?: number
          phrase_surface_weight_title?: number
          phrase_tier_factor_industry?: number
          phrase_tier_factor_primary?: number
          phrase_tier_factor_secondary?: number
          recency_max_age_days?: number
          threshold_min_total_score?: number
          updated_at?: string
        }
        Relationships: []
      }
      notification_settings: {
        Row: {
          created_at: string
          email_unsubscribed_at: string | null
          id: string
          job_match_email_enabled: boolean
          job_match_email_frequency: Database["public"]["Enums"]["job_match_email_frequency"]
          last_job_match_email_sent_at: string | null
          profile_id: string
          subscription_updates_email_enabled: boolean
          system_announcements_email_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_unsubscribed_at?: string | null
          id?: string
          job_match_email_enabled?: boolean
          job_match_email_frequency?: Database["public"]["Enums"]["job_match_email_frequency"]
          last_job_match_email_sent_at?: string | null
          profile_id: string
          subscription_updates_email_enabled?: boolean
          system_announcements_email_enabled?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          email_unsubscribed_at?: string | null
          id?: string
          job_match_email_enabled?: boolean
          job_match_email_frequency?: Database["public"]["Enums"]["job_match_email_frequency"]
          last_job_match_email_sent_at?: string | null
          profile_id?: string
          subscription_updates_email_enabled?: boolean
          system_announcements_email_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_settings_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      objections: {
        Row: {
          call_id: string | null
          category: string
          created_at: string
          email_id: string | null
          id: string
          notes: string | null
          source: string | null
        }
        ComputedFields: never
        Insert: {
          call_id?: string | null
          category: string
          created_at?: string
          email_id?: string | null
          id?: string
          notes?: string | null
          source?: string | null
        }
        Update: {
          call_id?: string | null
          category?: string
          created_at?: string
          email_id?: string | null
          id?: string
          notes?: string | null
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "objections_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "calls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "objections_email_id_fkey"
            columns: ["email_id"]
            isOneToOne: false
            referencedRelation: "reply_events"
            referencedColumns: ["id"]
          },
        ]
      }
      org_accounts: {
        Row: {
          billing_interval: string
          billing_profile_id: string
          converted_from_trial_grant_id: string | null
          created_at: string
          created_by: string | null
          discount_percent: number
          feature_tier: string
          id: string
          institutional_lead_id: string | null
          list_price_cents: number | null
          organization_name: string
          seat_count: number
          seats_used: number
          status: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          billing_interval?: string
          billing_profile_id: string
          converted_from_trial_grant_id?: string | null
          created_at?: string
          created_by?: string | null
          discount_percent?: number
          feature_tier: string
          id?: string
          institutional_lead_id?: string | null
          list_price_cents?: number | null
          organization_name: string
          seat_count: number
          seats_used?: number
          status?: string
          subscription_id?: string | null
        }
        Update: {
          billing_interval?: string
          billing_profile_id?: string
          converted_from_trial_grant_id?: string | null
          created_at?: string
          created_by?: string | null
          discount_percent?: number
          feature_tier?: string
          id?: string
          institutional_lead_id?: string | null
          list_price_cents?: number | null
          organization_name?: string
          seat_count?: number
          seats_used?: number
          status?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_accounts_billing_profile_id_fkey"
            columns: ["billing_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_accounts_converted_from_trial_grant_id_fkey"
            columns: ["converted_from_trial_grant_id"]
            isOneToOne: false
            referencedRelation: "trial_grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_accounts_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_accounts_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      org_seat_invites: {
        Row: {
          claimed: boolean
          email: string
          id: string
          invited_at: string
          org_account_id: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          claimed?: boolean
          email: string
          id?: string
          invited_at?: string
          org_account_id: string
          revoked_at?: string | null
        }
        Update: {
          claimed?: boolean
          email?: string
          id?: string
          invited_at?: string
          org_account_id?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_seat_invites_org_account_id_fkey"
            columns: ["org_account_id"]
            isOneToOne: false
            referencedRelation: "org_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_dry_run_log: {
        Row: {
          category: string
          id: string
          lead_organization_name: string
          rendered_body: string | null
          rendered_subject: string | null
          run_at: string
          suppressed: boolean
        }
        ComputedFields: never
        Insert: {
          category: string
          id?: string
          lead_organization_name: string
          rendered_body?: string | null
          rendered_subject?: string | null
          run_at?: string
          suppressed?: boolean
        }
        Update: {
          category?: string
          id?: string
          lead_organization_name?: string
          rendered_body?: string | null
          rendered_subject?: string | null
          run_at?: string
          suppressed?: boolean
        }
        Relationships: []
      }
      outreach_leads: {
        Row: {
          created_at: string
          found_at: string
          id: string
          post_snippet: string | null
          post_url: string
          poster_name: string | null
          signal_type: string | null
          source: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          found_at?: string
          id?: string
          post_snippet?: string | null
          post_url: string
          poster_name?: string | null
          signal_type?: string | null
          source: string
          status?: string
        }
        Update: {
          created_at?: string
          found_at?: string
          id?: string
          post_snippet?: string | null
          post_url?: string
          poster_name?: string | null
          signal_type?: string | null
          source?: string
          status?: string
        }
        Relationships: []
      }
      partner_seat_releases: {
        Row: {
          email: string
          institutional_lead_id: string
          released_at: string
          released_by: string | null
        }
        ComputedFields: never
        Insert: {
          email: string
          institutional_lead_id: string
          released_at?: string
          released_by?: string | null
        }
        Update: {
          email?: string
          institutional_lead_id?: string
          released_at?: string
          released_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_seat_releases_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_seat_requests: {
        Row: {
          created_at: string
          id: string
          institutional_lead_id: string
          note: string | null
          requested_by: string
          resolved_at: string | null
          resolved_by: string | null
          seats: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          institutional_lead_id: string
          note?: string | null
          requested_by: string
          resolved_at?: string | null
          resolved_by?: string | null
          seats: number
        }
        Update: {
          created_at?: string
          id?: string
          institutional_lead_id?: string
          note?: string | null
          requested_by?: string
          resolved_at?: string | null
          resolved_by?: string | null
          seats?: number
        }
        Relationships: [
          {
            foreignKeyName: "partner_seat_requests_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_seat_waitlist: {
        Row: {
          created_at: string
          email: string
          institutional_lead_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          institutional_lead_id: string
        }
        Update: {
          created_at?: string
          email?: string
          institutional_lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_seat_waitlist_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_staff: {
        Row: {
          created_at: string
          created_by: string | null
          email: string
          id: string
          institutional_lead_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          email: string
          id?: string
          institutional_lead_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string
          id?: string
          institutional_lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_staff_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      premium_insights_daily_usage: {
        Row: {
          count: number
          profile_id: string
          usage_date: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          profile_id: string
          usage_date: string
        }
        Update: {
          count?: number
          profile_id?: string
          usage_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "premium_insights_daily_usage_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      premium_waitlist: {
        Row: {
          created_at: string
          email: string
          id: string
          profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          profile_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "premium_waitlist_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          available_for_purchase: boolean
          category: Database["public"]["Enums"]["product_category"]
          description: string
          display_name: string
          id: string
          key: string
          price_cents: number
          stripe_product_id: string | null
        }
        ComputedFields: never
        Insert: {
          available_for_purchase?: boolean
          category: Database["public"]["Enums"]["product_category"]
          description?: string
          display_name: string
          id?: string
          key: string
          price_cents: number
          stripe_product_id?: string | null
        }
        Update: {
          available_for_purchase?: boolean
          category?: Database["public"]["Enums"]["product_category"]
          description?: string
          display_name?: string
          id?: string
          key?: string
          price_cents?: number
          stripe_product_id?: string | null
        }
        Relationships: []
      }
      profile_roles: {
        Row: {
          created_at: string
          profile_id: string
          role_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
          role_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          role_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_roles_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          ad_landing_page: string | null
          auth_user_id: string | null
          career_level: Database["public"]["Enums"]["career_level"] | null
          created_at: string | null
          current_employer: string | null
          current_industry: string | null
          current_job_title: string | null
          desired_salary_max: number | null
          desired_salary_min: number | null
          email: string
          first_name: string
          has_seen_walkthrough: boolean
          id: string
          landing_path: string | null
          last_active_at: string | null
          last_name: string
          location_radius_miles: number | null
          onboarding_completed: boolean | null
          open_to_relocation: boolean | null
          open_to_remote: boolean | null
          org_account_id: string | null
          partner_seat_claimed_at: string | null
          phone_number: string | null
          preferred_locations: string[] | null
          recruiter_visible: boolean
          referred_by_institutional_lead_id: string | null
          referrer_host: string | null
          requires_us_sponsorship: boolean | null
          resume_bucket_key: string | null
          stripe_customer_id: string | null
          target_job_title: string | null
          target_role_categories: string[] | null
          tj_click_id: string | null
          trial_grant_id: string | null
          updated_at: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          years_of_experience: number | null
        }
        ComputedFields: never
        Insert: {
          ad_landing_page?: string | null
          auth_user_id?: string | null
          career_level?: Database["public"]["Enums"]["career_level"] | null
          created_at?: string | null
          current_employer?: string | null
          current_industry?: string | null
          current_job_title?: string | null
          desired_salary_max?: number | null
          desired_salary_min?: number | null
          email: string
          first_name: string
          has_seen_walkthrough?: boolean
          id?: string
          landing_path?: string | null
          last_active_at?: string | null
          last_name: string
          location_radius_miles?: number | null
          onboarding_completed?: boolean | null
          open_to_relocation?: boolean | null
          open_to_remote?: boolean | null
          org_account_id?: string | null
          partner_seat_claimed_at?: string | null
          phone_number?: string | null
          preferred_locations?: string[] | null
          recruiter_visible?: boolean
          referred_by_institutional_lead_id?: string | null
          referrer_host?: string | null
          requires_us_sponsorship?: boolean | null
          resume_bucket_key?: string | null
          stripe_customer_id?: string | null
          target_job_title?: string | null
          target_role_categories?: string[] | null
          tj_click_id?: string | null
          trial_grant_id?: string | null
          updated_at?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          years_of_experience?: number | null
        }
        Update: {
          ad_landing_page?: string | null
          auth_user_id?: string | null
          career_level?: Database["public"]["Enums"]["career_level"] | null
          created_at?: string | null
          current_employer?: string | null
          current_industry?: string | null
          current_job_title?: string | null
          desired_salary_max?: number | null
          desired_salary_min?: number | null
          email?: string
          first_name?: string
          has_seen_walkthrough?: boolean
          id?: string
          landing_path?: string | null
          last_active_at?: string | null
          last_name?: string
          location_radius_miles?: number | null
          onboarding_completed?: boolean | null
          open_to_relocation?: boolean | null
          open_to_remote?: boolean | null
          org_account_id?: string | null
          partner_seat_claimed_at?: string | null
          phone_number?: string | null
          preferred_locations?: string[] | null
          recruiter_visible?: boolean
          referred_by_institutional_lead_id?: string | null
          referrer_host?: string | null
          requires_us_sponsorship?: boolean | null
          resume_bucket_key?: string | null
          stripe_customer_id?: string | null
          target_job_title?: string | null
          target_role_categories?: string[] | null
          tj_click_id?: string | null
          trial_grant_id?: string | null
          updated_at?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          years_of_experience?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_org_account_id_fkey"
            columns: ["org_account_id"]
            isOneToOne: false
            referencedRelation: "org_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_referred_by_institutional_lead_id_fkey"
            columns: ["referred_by_institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_trial_grant_id_fkey"
            columns: ["trial_grant_id"]
            isOneToOne: false
            referencedRelation: "trial_grants"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_evidence: {
        Row: {
          created_at: string
          found_at: string
          id: string
          prospect_id: string
          signal_type: string | null
          snippet: string | null
          source: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          found_at: string
          id?: string
          prospect_id: string
          signal_type?: string | null
          snippet?: string | null
          source: string
          url: string
        }
        Update: {
          created_at?: string
          found_at?: string
          id?: string
          prospect_id?: string
          signal_type?: string | null
          snippet?: string | null
          source?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_evidence_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "prospect_evidence_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_shortlists: {
        Row: {
          created_at: string
          expires_at: string
          first_viewed_at: string | null
          id: string
          job_alert_subscription_id: string | null
          jobs: NonNullable<Json>
          prospect_id: string | null
          status: string
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          first_viewed_at?: string | null
          id?: string
          job_alert_subscription_id?: string | null
          jobs: NonNullable<Json>
          prospect_id?: string | null
          status: string
          token: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          first_viewed_at?: string | null
          id?: string
          job_alert_subscription_id?: string | null
          jobs?: NonNullable<Json>
          prospect_id?: string | null
          status?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_shortlists_job_alert_subscription_id_fkey"
            columns: ["job_alert_subscription_id"]
            isOneToOne: false
            referencedRelation: "job_alert_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_shortlists_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "prospect_shortlists_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      prospects: {
        Row: {
          career_level: Database["public"]["Enums"]["career_level"] | null
          classified_at: string | null
          classifier_model: string | null
          consent_status: string
          country: string | null
          created_at: string
          do_not_contact: boolean
          email: string | null
          email_normalized: string | null
          first_name: string | null
          fit_score: number | null
          fit_scored_at: string | null
          id: string
          institutional_lead_id: string | null
          intent_reason: string | null
          intent_score: number | null
          kind: string
          last_name: string | null
          linkedin_url: string | null
          needs_sponsorship: boolean | null
          open_to_remote: boolean | null
          phone: string | null
          preferred_locations: string[] | null
          profile_id: string | null
          requires_us_sponsorship: boolean | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          segments: string[] | null
          source: string
          source_ref: string | null
          status: string
          target_job_title: string | null
          target_role_categories:
            | Database["public"]["Enums"]["role_category"][]
            | null
          updated_at: string
          years_of_experience: number | null
        }
        ComputedFields: never
        Insert: {
          career_level?: Database["public"]["Enums"]["career_level"] | null
          classified_at?: string | null
          classifier_model?: string | null
          consent_status?: string
          country?: string | null
          created_at?: string
          do_not_contact?: boolean
          email?: string | null
          email_normalized?: never
          first_name?: string | null
          fit_score?: number | null
          fit_scored_at?: string | null
          id?: string
          institutional_lead_id?: string | null
          intent_reason?: string | null
          intent_score?: number | null
          kind: string
          last_name?: string | null
          linkedin_url?: string | null
          needs_sponsorship?: boolean | null
          open_to_remote?: boolean | null
          phone?: string | null
          preferred_locations?: string[] | null
          profile_id?: string | null
          requires_us_sponsorship?: boolean | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          segments?: string[] | null
          source: string
          source_ref?: string | null
          status?: string
          target_job_title?: string | null
          target_role_categories?:
            | Database["public"]["Enums"]["role_category"][]
            | null
          updated_at?: string
          years_of_experience?: number | null
        }
        Update: {
          career_level?: Database["public"]["Enums"]["career_level"] | null
          classified_at?: string | null
          classifier_model?: string | null
          consent_status?: string
          country?: string | null
          created_at?: string
          do_not_contact?: boolean
          email?: string | null
          email_normalized?: never
          first_name?: string | null
          fit_score?: number | null
          fit_scored_at?: string | null
          id?: string
          institutional_lead_id?: string | null
          intent_reason?: string | null
          intent_score?: number | null
          kind?: string
          last_name?: string | null
          linkedin_url?: string | null
          needs_sponsorship?: boolean | null
          open_to_remote?: boolean | null
          phone?: string | null
          preferred_locations?: string[] | null
          profile_id?: string | null
          requires_us_sponsorship?: boolean | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          segments?: string[] | null
          source?: string
          source_ref?: string | null
          status?: string
          target_job_title?: string | null
          target_role_categories?:
            | Database["public"]["Enums"]["role_category"][]
            | null
          updated_at?: string
          years_of_experience?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "prospects_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospects_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospects_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      qr_scans: {
        Row: {
          campaign: string
          id: number
          scanned_at: string
        }
        ComputedFields: never
        Insert: {
          campaign: string
          id?: never
          scanned_at?: string
        }
        Update: {
          campaign?: string
          id?: never
          scanned_at?: string
        }
        Relationships: []
      }
      referral_clicks: {
        Row: {
          clicked_at: string
          code: string
          id: number
        }
        ComputedFields: never
        Insert: {
          clicked_at?: string
          code: string
          id?: never
        }
        Update: {
          clicked_at?: string
          code?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "referral_clicks_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["code"]
          },
        ]
      }
      referral_codes: {
        Row: {
          ambassador_id: string | null
          code: string
          created_at: string
          profile_id: string | null
        }
        ComputedFields: never
        Insert: {
          ambassador_id?: string | null
          code: string
          created_at?: string
          profile_id?: string | null
        }
        Update: {
          ambassador_id?: string | null
          code?: string
          created_at?: string
          profile_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_codes_ambassador_id_fkey"
            columns: ["ambassador_id"]
            isOneToOne: true
            referencedRelation: "ambassadors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_codes_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_rewards: {
        Row: {
          amount_cents: number | null
          decided_at: string
          decided_by: string
          decision: string
          id: string
          note: string | null
          referral_id: string
          referred_profile_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number | null
          decided_at?: string
          decided_by: string
          decision: string
          id?: string
          note?: string | null
          referral_id: string
          referred_profile_id: string
        }
        Update: {
          amount_cents?: number | null
          decided_at?: string
          decided_by?: string
          decision?: string
          id?: string
          note?: string | null
          referral_id?: string
          referred_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_rewards_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_rewards_referral_id_referred_profile_id_fkey"
            columns: ["referral_id", "referred_profile_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id", "referred_profile_id"]
          },
        ]
      }
      referrals: {
        Row: {
          cancelled_at: string | null
          code: string
          created_at: string
          eligible_at: string | null
          first_paid_at: string | null
          id: string
          referred_profile_id: string
          referrer_ambassador_id: string | null
          referrer_kind: string
          referrer_profile_id: string | null
          refunded_at: string | null
          signed_up_at: string
          status: string
          status_reason: string | null
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          code: string
          created_at?: string
          eligible_at?: string | null
          first_paid_at?: string | null
          id?: string
          referred_profile_id: string
          referrer_ambassador_id?: string | null
          referrer_kind: string
          referrer_profile_id?: string | null
          refunded_at?: string | null
          signed_up_at?: string
          status?: string
          status_reason?: string | null
        }
        Update: {
          cancelled_at?: string | null
          code?: string
          created_at?: string
          eligible_at?: string | null
          first_paid_at?: string | null
          id?: string
          referred_profile_id?: string
          referrer_ambassador_id?: string | null
          referrer_kind?: string
          referrer_profile_id?: string | null
          refunded_at?: string | null
          signed_up_at?: string
          status?: string
          status_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referrals_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "referrals_referred_profile_id_fkey"
            columns: ["referred_profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_ambassador_id_fkey"
            columns: ["referrer_ambassador_id"]
            isOneToOne: false
            referencedRelation: "ambassadors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_profile_id_fkey"
            columns: ["referrer_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reply_events: {
        Row: {
          assigned_to: string | null
          audience: string | null
          classify_attempts: number
          draft_generated_at: string | null
          draft_response: string | null
          extracted: Json | null
          from_email: string
          handled_at: string | null
          id: string
          institutional_lead_id: string | null
          last_classify_error: string | null
          message_id: string | null
          needs_manual_review: boolean
          next_action: string | null
          next_action_due: string | null
          processed: boolean
          profile_id: string | null
          prospect_id: string | null
          raw_body: string | null
          raw_subject: string | null
          received_at: string
          reply_class: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          audience?: string | null
          classify_attempts?: number
          draft_generated_at?: string | null
          draft_response?: string | null
          extracted?: Json | null
          from_email: string
          handled_at?: string | null
          id?: string
          institutional_lead_id?: string | null
          last_classify_error?: string | null
          message_id?: string | null
          needs_manual_review?: boolean
          next_action?: string | null
          next_action_due?: string | null
          processed?: boolean
          profile_id?: string | null
          prospect_id?: string | null
          raw_body?: string | null
          raw_subject?: string | null
          received_at?: string
          reply_class?: string | null
        }
        Update: {
          assigned_to?: string | null
          audience?: string | null
          classify_attempts?: number
          draft_generated_at?: string | null
          draft_response?: string | null
          extracted?: Json | null
          from_email?: string
          handled_at?: string | null
          id?: string
          institutional_lead_id?: string | null
          last_classify_error?: string | null
          message_id?: string | null
          needs_manual_review?: boolean
          next_action?: string | null
          next_action_due?: string | null
          processed?: boolean
          profile_id?: string | null
          prospect_id?: string | null
          raw_body?: string | null
          raw_subject?: string | null
          received_at?: string
          reply_class?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reply_events_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_events_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_events_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_events_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospect_send_eligibility"
            referencedColumns: ["prospect_id"]
          },
          {
            foreignKeyName: "reply_events_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      resume_advice_daily_usage: {
        Row: {
          count: number
          profile_id: string
          usage_date: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          profile_id: string
          usage_date: string
        }
        Update: {
          count?: number
          profile_id?: string
          usage_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "resume_advice_daily_usage_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      resume_checks: {
        Row: {
          completed_at: string | null
          created_at: string
          email_captured_at: string | null
          email_normalized: string | null
          error_message: string | null
          feedback: Json | null
          file_deleted_at: string | null
          file_path: string | null
          file_type: string
          has_job_description: boolean
          id: string
          ip_hash: string
          marketing_consent: boolean
          status: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          email_captured_at?: string | null
          email_normalized?: string | null
          error_message?: string | null
          feedback?: Json | null
          file_deleted_at?: string | null
          file_path?: string | null
          file_type: string
          has_job_description?: boolean
          id?: string
          ip_hash: string
          marketing_consent?: boolean
          status?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          email_captured_at?: string | null
          email_normalized?: string | null
          error_message?: string | null
          feedback?: Json | null
          file_deleted_at?: string | null
          file_path?: string | null
          file_type?: string
          has_job_description?: boolean
          id?: string
          ip_hash?: string
          marketing_consent?: boolean
          status?: string
        }
        Relationships: []
      }
      resume_products: {
        Row: {
          completed_at: string | null
          created_at: string
          daily_usage_date: string | null
          error_message: string | null
          freemium_credit_held: boolean
          id: string
          improvements_text: string | null
          job_match_id: string | null
          product_id: string
          profile_id: string
          requested_at: string
          status: Database["public"]["Enums"]["resume_product_status"]
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          daily_usage_date?: string | null
          error_message?: string | null
          freemium_credit_held?: boolean
          id?: string
          improvements_text?: string | null
          job_match_id?: string | null
          product_id: string
          profile_id: string
          requested_at?: string
          status?: Database["public"]["Enums"]["resume_product_status"]
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          daily_usage_date?: string | null
          error_message?: string | null
          freemium_credit_held?: boolean
          id?: string
          improvements_text?: string | null
          job_match_id?: string | null
          product_id?: string
          profile_id?: string
          requested_at?: string
          status?: Database["public"]["Enums"]["resume_product_status"]
        }
        Relationships: [
          {
            foreignKeyName: "resume_products_job_match_id_fkey"
            columns: ["job_match_id"]
            isOneToOne: false
            referencedRelation: "job_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resume_products_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resume_products_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ringcentral_sync_state: {
        Row: {
          id: number
          last_error: string | null
          last_run_at: string | null
          outbound_announcement_since: string | null
          synced_through: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          last_error?: string | null
          last_run_at?: string | null
          outbound_announcement_since?: string | null
          synced_through?: string | null
        }
        Update: {
          id?: number
          last_error?: string | null
          last_run_at?: string | null
          outbound_announcement_since?: string | null
          synced_through?: string | null
        }
        Relationships: []
      }
      roles: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      saved_jobs: {
        Row: {
          created_at: string
          id: string
          match_id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          match_id: string
          profile_id: string
        }
        Update: {
          created_at?: string
          id?: string
          match_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_jobs_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "job_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_jobs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_jobs: {
        Row: {
          created_at: string
          error_message: string | null
          finished_at: string | null
          function_name: string
          id: string
          payload: NonNullable<Json>
          run_at: string
          started_at: string | null
          status: Database["public"]["Enums"]["scheduled_job_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          finished_at?: string | null
          function_name: string
          id?: string
          payload?: NonNullable<Json>
          run_at: string
          started_at?: string | null
          status?: Database["public"]["Enums"]["scheduled_job_status"]
        }
        Update: {
          created_at?: string
          error_message?: string | null
          finished_at?: string | null
          function_name?: string
          id?: string
          payload?: NonNullable<Json>
          run_at?: string
          started_at?: string | null
          status?: Database["public"]["Enums"]["scheduled_job_status"]
        }
        Relationships: []
      }
      scraper_raw_jobs: {
        Row: {
          apply_link: string | null
          company_name: string
          date_scraped: string
          description: string | null
          employment_types: string[] | null
          id: string
          is_remote: boolean
          job_title: string
          location: string | null
          pay_max: number | null
          pay_min: number | null
          pay_type: Database["public"]["Enums"]["pay_type"] | null
          posted_date: string | null
          schedules: string[] | null
          status: Database["public"]["Enums"]["scraper_raw_job_status"]
        }
        ComputedFields: never
        Insert: {
          apply_link?: string | null
          company_name: string
          date_scraped?: string
          description?: string | null
          employment_types?: string[] | null
          id?: string
          is_remote?: boolean
          job_title: string
          location?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          posted_date?: string | null
          schedules?: string[] | null
          status?: Database["public"]["Enums"]["scraper_raw_job_status"]
        }
        Update: {
          apply_link?: string | null
          company_name?: string
          date_scraped?: string
          description?: string | null
          employment_types?: string[] | null
          id?: string
          is_remote?: boolean
          job_title?: string
          location?: string | null
          pay_max?: number | null
          pay_min?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          posted_date?: string | null
          schedules?: string[] | null
          status?: Database["public"]["Enums"]["scraper_raw_job_status"]
        }
        Relationships: []
      }
      scraper_search_terms: {
        Row: {
          id: number
          search_term: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          search_term?: string
        }
        Update: {
          id?: number
          search_term?: string
        }
        Relationships: []
      }
      seo_page_views: {
        Row: {
          day: string
          url_path: string
          views: number
        }
        ComputedFields: never
        Insert: {
          day: string
          url_path: string
          views?: number
        }
        Update: {
          day?: string
          url_path?: string
          views?: number
        }
        Relationships: []
      }
      seo_pages: {
        Row: {
          h1: string | null
          indexed: boolean | null
          intro_copy: string | null
          job_count: number | null
          last_generated: string | null
          meta_description: string | null
          page_data: Json | null
          page_type: string
          sample_listings: Json | null
          url_path: string
        }
        ComputedFields: never
        Insert: {
          h1?: string | null
          indexed?: boolean | null
          intro_copy?: string | null
          job_count?: number | null
          last_generated?: string | null
          meta_description?: string | null
          page_data?: Json | null
          page_type?: string
          sample_listings?: Json | null
          url_path: string
        }
        Update: {
          h1?: string | null
          indexed?: boolean | null
          intro_copy?: string | null
          job_count?: number | null
          last_generated?: string | null
          meta_description?: string | null
          page_data?: Json | null
          page_type?: string
          sample_listings?: Json | null
          url_path?: string
        }
        Relationships: []
      }
      shortlist_events: {
        Row: {
          created_at: string
          event: string
          id: number
          job_id: string | null
          shortlist_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: never
          job_id?: string | null
          shortlist_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: never
          job_id?: string | null
          shortlist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shortlist_events_shortlist_id_fkey"
            columns: ["shortlist_id"]
            isOneToOne: false
            referencedRelation: "prospect_shortlists"
            referencedColumns: ["id"]
          },
        ]
      }
      sic_codes: {
        Row: {
          csv_industry_code: string | null
          ewb_industry_code: string | null
          industry_title: string | null
        }
        ComputedFields: never
        Insert: {
          csv_industry_code?: string | null
          ewb_industry_code?: string | null
          industry_title?: string | null
        }
        Update: {
          csv_industry_code?: string | null
          ewb_industry_code?: string | null
          industry_title?: string | null
        }
        Relationships: []
      }
      sponsor_watch_events: {
        Row: {
          delta: NonNullable<Json>
          detected_at: string
          employer_id: string
          event_type: string
          fiscal_period: string
          id: string
          notified: boolean
        }
        ComputedFields: never
        Insert: {
          delta?: NonNullable<Json>
          detected_at?: string
          employer_id: string
          event_type: string
          fiscal_period: string
          id?: string
          notified?: boolean
        }
        Update: {
          delta?: NonNullable<Json>
          detected_at?: string
          employer_id?: string
          event_type?: string
          fiscal_period?: string
          id?: string
          notified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "sponsor_watch_events_employer_id_fkey"
            columns: ["employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
        ]
      }
      sponsor_watch_subscriptions: {
        Row: {
          created_at: string
          employer_id: string
          id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          employer_id: string
          id?: string
          profile_id: string
        }
        Update: {
          created_at?: string
          employer_id?: string
          id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sponsor_watch_subscriptions_employer_id_fkey"
            columns: ["employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sponsor_watch_subscriptions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sponsorship_heuristic_scores: {
        Row: {
          company_name: string
          employee_count: number | null
          heuristic_label: string | null
          heuristic_score: number | null
          last_calculated: string | null
        }
        ComputedFields: never
        Insert: {
          company_name: string
          employee_count?: number | null
          heuristic_label?: string | null
          heuristic_score?: number | null
          last_calculated?: string | null
        }
        Update: {
          company_name?: string
          employee_count?: number | null
          heuristic_label?: string | null
          heuristic_score?: number | null
          last_calculated?: string | null
        }
        Relationships: []
      }
      stripe_webhook_events: {
        Row: {
          error_message: string | null
          id: string
          outcome: string
          received_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          error_message?: string | null
          id: string
          outcome: string
          received_at?: string
          type: string
        }
        Update: {
          error_message?: string | null
          id?: string
          outcome?: string
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      subscription_product: {
        Row: {
          id: string
          product_id: string
          stripe_subscription_item_id: string | null
          subscription_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          product_id: string
          stripe_subscription_item_id?: string | null
          subscription_id: string
        }
        Update: {
          id?: string
          product_id?: string
          stripe_subscription_item_id?: string | null
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_product_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_product_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscription_reconciliation_audit: {
        Row: {
          id: string
          new_period_ends_at: string | null
          new_status: string | null
          note: string | null
          old_period_ends_at: string | null
          old_status: string | null
          reconciled_at: string
          source: string
          stripe_subscription_id: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          new_period_ends_at?: string | null
          new_status?: string | null
          note?: string | null
          old_period_ends_at?: string | null
          old_status?: string | null
          reconciled_at?: string
          source: string
          stripe_subscription_id: string
          subscription_id?: string | null
        }
        Update: {
          id?: string
          new_period_ends_at?: string | null
          new_status?: string | null
          note?: string | null
          old_period_ends_at?: string | null
          old_status?: string | null
          reconciled_at?: string
          source?: string
          stripe_subscription_id?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscription_reconciliation_audit_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          cancel_at: string | null
          cancel_at_period_end: boolean | null
          canceled_at: string | null
          cancellation_comment: string | null
          cancellation_feedback: string | null
          cancellation_reason: string | null
          current_period_ends_at: string | null
          id: string
          past_due_since: string | null
          profile_id: string
          status: Database["public"]["Enums"]["subscription_status"]
          stripe_subscription_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_at?: string | null
          cancel_at_period_end?: boolean | null
          canceled_at?: string | null
          cancellation_comment?: string | null
          cancellation_feedback?: string | null
          cancellation_reason?: string | null
          current_period_ends_at?: string | null
          id?: string
          past_due_since?: string | null
          profile_id: string
          status: Database["public"]["Enums"]["subscription_status"]
          stripe_subscription_id: string
        }
        Update: {
          cancel_at?: string | null
          cancel_at_period_end?: boolean | null
          canceled_at?: string | null
          cancellation_comment?: string | null
          cancellation_feedback?: string | null
          cancellation_reason?: string | null
          current_period_ends_at?: string | null
          id?: string
          past_due_since?: string | null
          profile_id?: string
          status?: Database["public"]["Enums"]["subscription_status"]
          stripe_subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_chat_requests: {
        Row: {
          created_at: string
          id: number
          ip_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          ip_hash: string
        }
        Update: {
          created_at?: string
          id?: never
          ip_hash?: string
        }
        Relationships: []
      }
      support_doc_chunks: {
        Row: {
          chunk_index: number
          content: string
          embedding: string | null
          id: string
          source_doc: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chunk_index: number
          content: string
          embedding?: string | null
          id?: string
          source_doc: string
          updated_at?: string
        }
        Update: {
          chunk_index?: number
          content?: string
          embedding?: string | null
          id?: string
          source_doc?: string
          updated_at?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email_normalized: string
          id: string
          profile_id: string | null
          provider_event_id: string | null
          reason: string
          scope: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_normalized: string
          id?: string
          profile_id?: string | null
          provider_event_id?: string | null
          reason: string
          scope: string
          source: string
        }
        Update: {
          created_at?: string
          email_normalized?: string
          id?: string
          profile_id?: string | null
          provider_event_id?: string | null
          reason?: string
          scope?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppressed_emails_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      system_announcements: {
        Row: {
          created_at: string
          created_by: string | null
          email_body_html: string
          email_subject: string
          id: string
          published_at: string | null
          slug: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          email_body_html: string
          email_subject: string
          id?: string
          published_at?: string | null
          slug: string
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email_body_html?: string
          email_subject?: string
          id?: string
          published_at?: string | null
          slug?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_announcements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      template_approvals: {
        Row: {
          approved_at: string
          approved_by: string | null
          content_hash: string
          id: string
          note: string | null
          template_key: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approved_by?: string | null
          content_hash: string
          id?: string
          note?: string | null
          template_key: string
        }
        Update: {
          approved_at?: string
          approved_by?: string | null
          content_hash?: string
          id?: string
          note?: string | null
          template_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "template_approvals_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      trial_grants: {
        Row: {
          created_at: string
          created_by: string | null
          ended_notice_sent_at: string | null
          expires_at: string
          feature_tier: string
          id: string
          institutional_lead_id: string | null
          invite_code: string
          organization_name: string
          reminder_14d_sent_at: string | null
          reminder_3d_sent_at: string | null
          seat_count: number
          seats_used: number
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ended_notice_sent_at?: string | null
          expires_at: string
          feature_tier: string
          id?: string
          institutional_lead_id?: string | null
          invite_code: string
          organization_name: string
          reminder_14d_sent_at?: string | null
          reminder_3d_sent_at?: string | null
          seat_count: number
          seats_used?: number
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ended_notice_sent_at?: string | null
          expires_at?: string
          feature_tier?: string
          id?: string
          institutional_lead_id?: string | null
          invite_code?: string
          organization_name?: string
          reminder_14d_sent_at?: string | null
          reminder_3d_sent_at?: string | null
          seat_count?: number
          seats_used?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "trial_grants_institutional_lead_id_fkey"
            columns: ["institutional_lead_id"]
            isOneToOne: false
            referencedRelation: "institutional_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      uscis_h1b_hub: {
        Row: {
          amended_approvals: number | null
          amended_denials: number | null
          change_employer_approvals: number | null
          change_employer_denials: number | null
          change_same_employer_approvals: number | null
          change_same_employer_denials: number | null
          city: string | null
          continuation_approvals: number | null
          continuation_denials: number | null
          created_at: string
          employer_id: string | null
          employer_name_raw: string
          fiscal_year: number
          id: string
          naics_code: string | null
          new_concurrent_approvals: number | null
          new_concurrent_denials: number | null
          new_employment_approvals: number | null
          new_employment_denials: number | null
          state: string | null
          tax_id_last4: string | null
          zip: string | null
        }
        ComputedFields: never
        Insert: {
          amended_approvals?: number | null
          amended_denials?: number | null
          change_employer_approvals?: number | null
          change_employer_denials?: number | null
          change_same_employer_approvals?: number | null
          change_same_employer_denials?: number | null
          city?: string | null
          continuation_approvals?: number | null
          continuation_denials?: number | null
          created_at?: string
          employer_id?: string | null
          employer_name_raw: string
          fiscal_year: number
          id?: string
          naics_code?: string | null
          new_concurrent_approvals?: number | null
          new_concurrent_denials?: number | null
          new_employment_approvals?: number | null
          new_employment_denials?: number | null
          state?: string | null
          tax_id_last4?: string | null
          zip?: string | null
        }
        Update: {
          amended_approvals?: number | null
          amended_denials?: number | null
          change_employer_approvals?: number | null
          change_employer_denials?: number | null
          change_same_employer_approvals?: number | null
          change_same_employer_denials?: number | null
          city?: string | null
          continuation_approvals?: number | null
          continuation_denials?: number | null
          created_at?: string
          employer_id?: string | null
          employer_name_raw?: string
          fiscal_year?: number
          id?: string
          naics_code?: string | null
          new_concurrent_approvals?: number | null
          new_concurrent_denials?: number | null
          new_employment_approvals?: number | null
          new_employment_denials?: number | null
          state?: string | null
          tax_id_last4?: string | null
          zip?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "uscis_h1b_hub_employer_id_fkey"
            columns: ["employer_id"]
            isOneToOne: false
            referencedRelation: "employers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      prospect_send_eligibility: {
        Row: {
          consent_status: string | null
          country: string | null
          eligible: boolean | null
          email_normalized: string | null
          ineligible_reason: string | null
          kind: string | null
          prospect_id: string | null
          source: string | null
          status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_referral_queue: { Args: Record<PropertyKey, never>; Returns: Json }
      apply_unsubscribe: {
        Args: {
          p_email: string
          p_profile_id: string
          p_scope: string
          p_source: string
        }
        Returns: string
      }
      bump_employer_daily_reveal_count: {
        Args: { p_daily_limit: number; p_employer_account_id: string }
        Returns: number
      }
      bump_employer_daily_search_count: {
        Args: { p_daily_limit: number; p_employer_account_id: string }
        Returns: number
      }
      call_funnel_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      call_queue_audience: {
        Args: {
          p_lead_category: string
          p_needs_sponsorship: boolean
          p_prospect_kind: string
          p_segments: string[]
        }
        Returns: string
      }
      call_queue_facts: {
        Args: Record<PropertyKey, never>
        Returns: {
          attempts_14d: number
          audience: string
          display_name: string
          do_not_contact: boolean
          email: string
          follow_up_due: boolean
          ineligible_reason: string
          last_attempt_at: string
          last_contact_at: string
          last_next_step: string
          lead_score: number
          lead_stage: string
          organization: string
          past_objections: string[]
          permanent_stop: boolean
          phone: string
          positive_reply_at: string
          segments: string[]
          subject_id: string
          subject_kind: string
          suppressed: boolean
          target_job_title: string
        }[]
      }
      campaign_variant_funnel: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      cancellation_dashboard_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      check_phone_available: { Args: { phone_input: string }; Returns: boolean }
      claim_partner_seat: { Args: Record<PropertyKey, never>; Returns: Json }
      claim_premium_insights_for_addon: {
        Args: {
          p_daily_limit: number
          p_job_match_id: string
          p_profile_id: string
        }
        Returns: {
          daily_limit: number
          daily_used: number
          err: string
          hiring_contact_id: string
          ok: boolean
        }[]
      }
      claim_scraper_raw_jobs: {
        Args: { p_limit: number }
        Returns: {
          apply_link: string | null
          company_name: string
          date_scraped: string
          description: string | null
          employment_types: string[] | null
          id: string
          is_remote: boolean
          job_title: string
          location: string | null
          pay_max: number | null
          pay_min: number | null
          pay_type: Database["public"]["Enums"]["pay_type"] | null
          posted_date: string | null
          schedules: string[] | null
          status: Database["public"]["Enums"]["scraper_raw_job_status"]
        }[]
        SetofOptions: {
          from: "*"
          to: "scraper_raw_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      clean_scraper_raw_jobs_n8n_parity: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      closed_job_ids_among: { Args: { p_job_ids: string[] }; Returns: string[] }
      closed_jobs_report: { Args: Record<PropertyKey, never>; Returns: Json }
      confirm_job_alert: {
        Args: { p_not_before: string; p_token_hash: string }
        Returns: string
      }
      create_user_profile: {
        Args: {
          first_name: string
          last_name: string
          phone_number?: string
          user_email: string
          user_id: string
        }
        Returns: Json
      }
      create_user_profile_and_organization: {
        Args: {
          booking_link?: string
          first_name: string
          last_name: string
          org_domain?: string
          org_name?: string
          user_email: string
          user_id: string
        }
        Returns: Json
      }
      current_marketing_consent: {
        Args: { p_profile_id: string }
        Returns: boolean
      }
      current_user_has_role: { Args: { role_name: string }; Returns: boolean }
      decide_ambassador_application: {
        Args: {
          p_admin_profile_id: string
          p_application_id: string
          p_decision: string
          p_note?: string
        }
        Returns: string
      }
      decide_referral_reward: {
        Args: {
          p_admin_profile_id: string
          p_decision: string
          p_note?: string
          p_referral_id: string
        }
        Returns: {
          amount_cents: number | null
          decided_at: string
          decided_by: string
          decision: string
          id: string
          note: string | null
          referral_id: string
          referred_profile_id: string
        }
        SetofOptions: {
          from: "*"
          to: "referral_rewards"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      enable_premium_addon: {
        Args: { addon_type: string; user_id: string }
        Returns: boolean
      }
      free_tool_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      get_my_ambassador_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_referral: { Args: Record<PropertyKey, never>; Returns: Json }
      growth_dashboard_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      hide_closed_jobs_on: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      increment_seo_page_view: {
        Args: { p_url_path: string }
        Returns: undefined
      }
      institutional_pipeline_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      institutional_stage_from_status: {
        Args: { p_current: string; p_status: string }
        Returns: string
      }
      institutional_stage_rank: { Args: { p_stage: string }; Returns: number }
      institutional_status_for_stage: {
        Args: { p_old_status: string; p_stage: string }
        Returns: string
      }
      is_email_suppressed: {
        Args: { p_email: string; p_kind: string }
        Returns: boolean
      }
      is_partner_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      issue_referral_code: {
        Args: { p_ambassador_id: string; p_profile_id: string }
        Returns: string
      }
      job_alert_dashboard_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      job_closed: { Args: { p_job_id: string }; Returns: boolean }
      job_is_closed: { Args: { p_job_id: string }; Returns: boolean }
      match_call_subject: {
        Args: { p_phone: string }
        Returns: {
          institutional_lead_id: string
          profile_id: string
          prospect_id: string
        }[]
      }
      match_support_chunks: {
        Args: {
          match_count?: number
          match_threshold?: number
          query_embedding: string
        }
        Returns: {
          content: string
          id: string
          similarity: number
          source_doc: string
        }[]
      }
      new_referral_code: { Args: Record<PropertyKey, never>; Returns: string }
      normalize_email: { Args: { p_email: string }; Returns: string }
      normalize_employer_name: { Args: { p_name: string }; Returns: string }
      normalize_phone_e164: { Args: { p_phone: string }; Returns: string }
      org_account_is_live: { Args: { p_org_id: string }; Returns: boolean }
      organic_growth_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      outreach_send_state: {
        Args: { p_lead_id: string; p_prospect_id: string; p_since: string }
        Returns: Json
      }
      partner_insights: {
        Args: { p_lead_id: string; p_since?: string }
        Returns: Json
      }
      partner_summaries: {
        Args: Record<PropertyKey, never>
        Returns: {
          activated: number
          active_30d: number
          applications_30d: number
          lead_id: string
          onboarded: number
          seat_holders: number
        }[]
      }
      profile_has_live_access: {
        Args: { p_profile_id: string }
        Returns: boolean
      }
      profile_is_admin: { Args: { p_profile_id: string }; Returns: boolean }
      purge_expired_call_transcripts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_corporate_inquiry: {
        Args: {
          p_category: string
          p_company: string
          p_email: string
          p_employee_count: number
          p_layoff_size: number
          p_name: string
          p_timeline: string
          p_title: string
        }
        Returns: {
          created: boolean
          from_stage: string
          lead_id: string
          to_stage: string
        }[]
      }
      record_email_delivery_event: {
        Args: { p_at?: string; p_message_id: string; p_status: string }
        Returns: number
      }
      record_landing_event: {
        Args: {
          p_event: string
          p_ip_hash: string
          p_page: string
          p_tj_click_id: string
          p_user_agent_short: string
          p_utm_campaign: string
          p_utm_content: string
        }
        Returns: boolean
      }
      record_qr_scan: { Args: { p_campaign: string }; Returns: undefined }
      record_referral_cancellation: {
        Args: { p_at: string; p_referred_profile_id: string }
        Returns: undefined
      }
      record_referral_click: { Args: { p_code: string }; Returns: undefined }
      record_referral_first_payment: {
        Args: {
          p_card_fingerprint: string
          p_paid_at: string
          p_referred_profile_id: string
          p_referrer_card_fingerprints: string[]
          p_stripe_customer_id: string
        }
        Returns: string
      }
      record_referral_refund: {
        Args: { p_at: string; p_stripe_customer_id: string }
        Returns: undefined
      }
      recovery_candidates: {
        Args: Record<PropertyKey, never>
        Returns: {
          abandoned_checkout_at: string
          abandoned_checkout_proxy: boolean
          created_at: string
          email: string
          email_confirmed: boolean
          first_name: string
          has_any_sub: boolean
          has_canceled_sub: boolean
          has_resume: boolean
          job_searches_used: number
          last_seen_at: string
          max_job_searches: number
          onboarding_completed: boolean
          profile_id: string
          requires_us_sponsorship: boolean
          target_job_title: string
        }[]
      }
      recovery_funnel_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      recovery_send_state: { Args: { p_profile_id: string }; Returns: Json }
      redeem_daily_resume_advice: {
        Args: {
          p_daily_limit: number
          p_job_match_id: string
          p_product_id: string
          p_profile_id: string
        }
        Returns: {
          daily_limit: number
          daily_used: number
          err: string
          ok: boolean
          resume_product_id: string
        }[]
      }
      redeem_freemium_premium_insights: {
        Args: { p_job_match_id: string; p_profile_id: string }
        Returns: {
          err: string
          hiring_contact_id: string
          max_premium_insights: number
          ok: boolean
          premium_insights_used: number
        }[]
      }
      redeem_freemium_resume_advice: {
        Args: {
          p_job_match_id: string
          p_product_id: string
          p_profile_id: string
        }
        Returns: {
          err: string
          max_resume_advice: number
          ok: boolean
          resume_advice_used: number
          resume_product_id: string
        }[]
      }
      referral_awaiting_payment: {
        Args: { p_referred_profile_id: string }
        Returns: {
          referral_id: string
          referrer_stripe_customer_id: string
        }[]
      }
      referral_dashboard_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      referral_email_key: { Args: { p_email: string }; Returns: string }
      referral_referrer_identity: {
        Args: { p_code: string }
        Returns: {
          ambassador_id: string
          email_key: string
          kind: string
          profile_id: string
          stripe_customer_id: string
        }[]
      }
      referral_reward_cents: { Args: { p_kind: string }; Returns: number }
      referral_self_reason_at_signup: {
        Args: { p_code: string; p_email: string; p_profile_id: string }
        Returns: string
      }
      refresh_referral_eligibility: {
        Args: { p_now?: string }
        Returns: undefined
      }
      refresh_warn_sponsor_evidence: {
        Args: { p_now?: string }
        Returns: number
      }
      refund_apollo_credits: {
        Args: { p_amount: number; p_name: string }
        Returns: undefined
      }
      refund_daily_premium_insights: {
        Args: { p_hiring_contact_id: string }
        Returns: undefined
      }
      refund_daily_resume_advice: {
        Args: { p_resume_product_id: string }
        Returns: undefined
      }
      refund_freemium_premium_insights: {
        Args: { p_hiring_contact_id: string; p_profile_id: string }
        Returns: undefined
      }
      refund_resume_advice: {
        Args: { p_resume_product_id: string }
        Returns: undefined
      }
      reset_apollo_limits_usage: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      resume_check_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      reverse_recruiting_funnel: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      set_institutional_lead_stage: {
        Args: {
          p_admin_profile_id: string
          p_lead_id: string
          p_lost_reason?: string
          p_note?: string
          p_stage: string
        }
        Returns: {
          campaign: string | null
          category: string
          city: string | null
          contact_email: string | null
          created_at: string
          decision_maker_name: string | null
          decision_maker_title: string | null
          email_domains: string[]
          estimated_seats: number | null
          id: string
          last_send_attempted_at: string | null
          last_send_error: string | null
          lead_score: number | null
          lost_reason: string | null
          next_action: string | null
          opportunity_score: number | null
          opportunity_score_base: number | null
          opportunity_value: number | null
          organization_name: string
          ownership: string | null
          phone: string | null
          provider_message_id: string | null
          recommended_package: string | null
          reply_class: string | null
          scorecard_id: string | null
          seats_full_notified_at: string | null
          signals: Json | null
          source: string
          sponsor_employer_id: string | null
          sponsor_evidence: Json | null
          sponsor_score_boost: number
          stage: string
          stage_changed_at: string
          state: string | null
          status: string
          student_size: number | null
          updated_at: string
          website: string | null
        }
        SetofOptions: {
          from: "*"
          to: "institutional_leads"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_own_email_unsubscribed: {
        Args: { p_unsubscribed: boolean }
        Returns: undefined
      }
      set_own_marketing_consent: {
        Args: { p_granted: boolean; p_wording_version: string }
        Returns: undefined
      }
      sponsor_score_boost_for: {
        Args: { p_certified_2y: number }
        Returns: number
      }
      submit_ambassador_application: {
        Args: {
          p_audience_size: number
          p_email: string
          p_links: string[]
          p_name: string
          p_type: string
          p_why: string
        }
        Returns: string
      }
      sum_counted_lca_positions: {
        Args: { p_employer_ids: string[] }
        Returns: {
          counted_positions: number
          employer_id: string
        }[]
      }
      suppress_email: {
        Args: {
          p_email: string
          p_profile_id?: string
          p_provider_event_id?: string
          p_reason: string
          p_scope: string
          p_source: string
        }
        Returns: undefined
      }
      touch_last_active: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      try_consume_apollo_credits: {
        Args: { p_amount: number; p_name: string }
        Returns: {
          credit_limit: number
          ok: boolean
          usage_after: number
        }[]
      }
      try_consume_freemium_job_search: {
        Args: { p_profile_id: string }
        Returns: {
          job_searches_used: number
          max_job_searches: number
          success: boolean
        }[]
      }
      try_consume_interview_question: {
        Args: { p_daily_limit: number; p_profile_id: string }
        Returns: {
          daily_limit: number
          ok: boolean
          used: number
        }[]
      }
      upsert_ringcentral_calls: { Args: { p_calls: Json }; Returns: Json }
      vacancy_check_candidates: {
        Args: { p_limit: number }
        Returns: {
          apply_link: string
          job_id: string
          last_checked_at: string
          tier: number
        }[]
      }
    }
    Enums: {
      application_status:
        | "saved"
        | "applied"
        | "interviewing"
        | "rejected"
        | "ghosted"
      bd_leads_status:
        | "New"
        | "Ready to Process"
        | "Processed"
        | "NOT FOUND"
        | "Ready for AI Personalization"
        | "Invalid Email"
      career_level: "entry_mid" | "senior_management" | "director_vp_c_level"
      email_event_status:
        | "sent"
        | "failed"
        | "delivered"
        | "bounced"
        | "complained"
      email_event_type:
        | "job_match_digest"
        | "subscription_update"
        | "system_announcement"
        | "sponsor_watch_alert"
        | "reveal_request_received"
        | "outbound"
        | "recovery"
        | "job_alert"
      job_hiring_contacts_status:
        | "pending"
        | "complete"
        | "failed"
        | "cancelled"
      job_match_email_frequency: "immediate" | "daily" | "weekly"
      job_processor_run_status: "queued" | "running" | "completed" | "failed"
      pay_type: "hour" | "year" | "month" | "week" | "day"
      product_category:
        | "base_plan"
        | "subscription_addon"
        | "one_time_addon"
        | "one_time_item"
      product_type: "subscription" | "payment"
      resume_product_status: "pending" | "complete" | "cancelled" | "failed"
      role_category:
        | "operations"
        | "maintenance"
        | "engineering"
        | "management"
        | "executive"
        | "other"
      scheduled_job_status: "pending" | "running" | "completed" | "failed"
      scraper_raw_job_status: "pending" | "processed" | "processing" | "skipped"
      sponsorship_likelihood: "Low" | "Medium" | "High" | "N/A"
      subscription_status: "trial" | "active" | "canceled" | "past_due"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      application_status: [
        "saved",
        "applied",
        "interviewing",
        "rejected",
        "ghosted",
      ],
      bd_leads_status: [
        "New",
        "Ready to Process",
        "Processed",
        "NOT FOUND",
        "Ready for AI Personalization",
        "Invalid Email",
      ],
      career_level: ["entry_mid", "senior_management", "director_vp_c_level"],
      email_event_status: [
        "sent",
        "failed",
        "delivered",
        "bounced",
        "complained",
      ],
      email_event_type: [
        "job_match_digest",
        "subscription_update",
        "system_announcement",
        "sponsor_watch_alert",
        "reveal_request_received",
        "outbound",
        "recovery",
        "job_alert",
      ],
      job_hiring_contacts_status: [
        "pending",
        "complete",
        "failed",
        "cancelled",
      ],
      job_match_email_frequency: ["immediate", "daily", "weekly"],
      job_processor_run_status: ["queued", "running", "completed", "failed"],
      pay_type: ["hour", "year", "month", "week", "day"],
      product_category: [
        "base_plan",
        "subscription_addon",
        "one_time_addon",
        "one_time_item",
      ],
      product_type: ["subscription", "payment"],
      resume_product_status: ["pending", "complete", "cancelled", "failed"],
      role_category: [
        "operations",
        "maintenance",
        "engineering",
        "management",
        "executive",
        "other",
      ],
      scheduled_job_status: ["pending", "running", "completed", "failed"],
      scraper_raw_job_status: ["pending", "processed", "processing", "skipped"],
      sponsorship_likelihood: ["Low", "Medium", "High", "N/A"],
      subscription_status: ["trial", "active", "canceled", "past_due"],
    },
  },
} as const
