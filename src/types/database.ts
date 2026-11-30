// Database types for the Supabase client.
//
// Hand-written to match supabase/migrations/20261127000001_foundation.sql, in the same shape
// `supabase gen types` produces. Once a Supabase project is linked, REPLACE this file with
// `npm run db:types` and keep it generated from then on.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Timestamps = { created_at: string; updated_at: string };

export type Database = {
  __InternalSupabase: { PostgrestVersion: "12" };
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          default_currency: string;
          timezone: string;
          locale: string;
          legal_name: string | null;
          tax_id: string | null;
          address: string | null;
          payment_instructions: string | null;
        } & Timestamps;
        Insert: { id?: string; name: string; slug: string; default_currency?: string; timezone?: string; locale?: string; created_at?: string; updated_at?: string };
        Update: {
          name?: string;
          default_currency?: string;
          timezone?: string;
          locale?: string;
          legal_name?: string | null;
          tax_id?: string | null;
          address?: string | null;
          payment_instructions?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: { id: string; email: string; full_name: string | null; avatar_url: string | null; locale: string | null } & Timestamps;
        Insert: { id: string; email: string; full_name?: string | null; avatar_url?: string | null; locale?: string | null };
        Update: { full_name?: string | null; avatar_url?: string | null; locale?: string | null };
        Relationships: [];
      };
      memberships: {
        Row: { id: string; organization_id: string; user_id: string; role: Database["public"]["Enums"]["org_role"]; title: string | null } & Timestamps;
        Insert: { id?: string; organization_id: string; user_id: string; role: Database["public"]["Enums"]["org_role"]; title?: string | null };
        Update: { role?: Database["public"]["Enums"]["org_role"]; title?: string | null };
        Relationships: [
          { foreignKeyName: "memberships_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "memberships_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ];
      };
      clients: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          legal_name: string | null;
          website: string | null;
          domain: string | null;
          industry: string | null;
          status: Database["public"]["Enums"]["client_status"];
          owner_id: string | null;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          legal_name?: string | null;
          website?: string | null;
          domain?: string | null;
          industry?: string | null;
          status?: Database["public"]["Enums"]["client_status"];
          owner_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          legal_name?: string | null;
          website?: string | null;
          domain?: string | null;
          industry?: string | null;
          status?: Database["public"]["Enums"]["client_status"];
          owner_id?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      contacts: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          full_name: string;
          email: string | null;
          phone: string | null;
          title: string | null;
          is_primary: boolean;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          full_name: string;
          email?: string | null;
          phone?: string | null;
          title?: string | null;
          is_primary?: boolean;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: { full_name?: string; email?: string | null; phone?: string | null; title?: string | null; is_primary?: boolean; notes?: string | null };
        Relationships: [
          {
            foreignKeyName: "contacts_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      projects: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          name: string;
          description: string | null;
          status: Database["public"]["Enums"]["project_status"];
          owner_id: string | null;
          start_date: string | null;
          due_date: string | null;
          completed_at: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          name: string;
          description?: string | null;
          status?: Database["public"]["Enums"]["project_status"];
          owner_id?: string | null;
          start_date?: string | null;
          due_date?: string | null;
          completed_at?: string | null;
          created_by?: string | null;
        };
        Update: {
          client_id?: string;
          name?: string;
          description?: string | null;
          status?: Database["public"]["Enums"]["project_status"];
          owner_id?: string | null;
          start_date?: string | null;
          due_date?: string | null;
          completed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      project_members: {
        Row: { organization_id: string; project_id: string; user_id: string; added_by: string | null; added_at: string };
        Insert: { organization_id: string; project_id: string; user_id: string; added_by?: string | null; added_at?: string };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "project_members_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: number;
          organization_id: string;
          actor_id: string | null;
          action: string;
          entity: string;
          entity_id: string | null;
          changes: Json | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      project_finances: {
        Row: {
          project_id: string;
          organization_id: string;
          currency: string;
          contract_cents: number;
          tax_rate_bps: number | null;
          tax_cents: number | null;
          collected_cents: number | null;
          outstanding_cents: number;
          invoice_ref: string | null;
          payment_due_date: string | null;
          as_of: string;
          source: string;
          notes: string | null;
          opening_collected_cents: number | null;
          opening_outstanding_cents: number | null;
          invoiced_cents: number;
        } & Timestamps;
        Insert: {
          project_id: string;
          organization_id: string;
          currency?: string;
          contract_cents: number;
          tax_rate_bps?: number | null;
          collected_cents?: number | null;
          outstanding_cents?: number;
          opening_collected_cents?: number | null;
          opening_outstanding_cents?: number | null;
          invoice_ref?: string | null;
          payment_due_date?: string | null;
          as_of: string;
          source: string;
          notes?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["project_finances"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "project_finances_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: true;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      partners: {
        Row: { id: string; organization_id: string; full_name: string; email: string | null; user_id: string | null } & Timestamps;
        Insert: { id?: string; organization_id: string; full_name: string; email?: string | null; user_id?: string | null };
        Update: { full_name?: string; email?: string | null; user_id?: string | null };
        Relationships: [];
      };
      project_splits: {
        Row: { organization_id: string; project_id: string; partner_id: string; role: Database["public"]["Enums"]["split_role"]; percent_bps: number };
        Insert: { organization_id: string; project_id: string; partner_id: string; role: Database["public"]["Enums"]["split_role"]; percent_bps: number };
        Update: { percent_bps?: number };
        Relationships: [
          {
            foreignKeyName: "project_splits_organization_id_partner_id_fkey";
            columns: ["organization_id", "partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "project_splits_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      partner_payouts: {
        Row: {
          id: string;
          organization_id: string;
          partner_id: string;
          amount_cents: number;
          currency: string;
          paid_month: string | null;
          description: string;
          source: string;
          import_key: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          partner_id: string;
          amount_cents: number;
          currency?: string;
          paid_month?: string | null;
          description: string;
          source: string;
          import_key?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["partner_payouts"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "partner_payouts_organization_id_partner_id_fkey";
            columns: ["organization_id", "partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      financial_snapshots: {
        Row: {
          id: string;
          organization_id: string;
          key: string;
          title: string;
          basis: "accrual" | "cash";
          period_start: string;
          period_end: string;
          reconciled_through: string | null;
          currency: string;
          source: string;
          audience: "finance" | "admins";
          data: Json;
          imported_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          key: string;
          title: string;
          basis: "accrual" | "cash";
          period_start: string;
          period_end: string;
          reconciled_through?: string | null;
          currency?: string;
          source: string;
          audience?: "finance" | "admins";
          data: Json;
          imported_by?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["financial_snapshots"]["Insert"]>;
        Relationships: [];
      };
      pipeline_stages: {
        Row: {
          id: string;
          organization_id: string;
          key: string;
          name: string;
          kind: Database["public"]["Enums"]["stage_kind"];
          position: number;
          probability_bps: number;
          created_at: string;
        };
        Insert: never;
        Update: { name?: string; position?: number; probability_bps?: number };
        Relationships: [];
      };
      opportunities: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          contact_id: string | null;
          title: string;
          stage_id: string;
          value_cents: number | null;
          currency: string;
          owner_id: string | null;
          source: Database["public"]["Enums"]["lead_source"];
          source_detail: string | null;
          brought_by_partner_id: string | null;
          brought_by_kind: Database["public"]["Enums"]["origination_kind"] | null;
          expected_close_on: string | null;
          next_follow_up_on: string | null;
          closed_on: string | null;
          lost_reason: string | null;
          won_project_id: string | null;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          contact_id?: string | null;
          title: string;
          stage_id: string;
          value_cents?: number | null;
          currency?: string;
          owner_id?: string | null;
          source?: Database["public"]["Enums"]["lead_source"];
          source_detail?: string | null;
          brought_by_partner_id?: string | null;
          brought_by_kind?: Database["public"]["Enums"]["origination_kind"] | null;
          expected_close_on?: string | null;
          next_follow_up_on?: string | null;
          closed_on?: string | null;
          lost_reason?: string | null;
          won_project_id?: string | null;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["opportunities"]["Insert"], "organization_id">>;
        Relationships: [
          {
            foreignKeyName: "opportunities_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "opportunities_organization_id_stage_id_fkey";
            columns: ["organization_id", "stage_id"];
            isOneToOne: false;
            referencedRelation: "pipeline_stages";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "opportunities_contact_fk";
            columns: ["organization_id", "client_id", "contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["organization_id", "client_id", "id"];
          },
          {
            foreignKeyName: "opportunities_organization_id_brought_by_partner_id_fkey";
            columns: ["organization_id", "brought_by_partner_id"];
            isOneToOne: false;
            referencedRelation: "partners";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      activities: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          opportunity_id: string | null;
          kind: Database["public"]["Enums"]["activity_kind"];
          body: string;
          occurred_at: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          opportunity_id?: string | null;
          kind?: Database["public"]["Enums"]["activity_kind"];
          body: string;
          occurred_at?: string;
          created_by?: string | null;
        };
        Update: { body?: string };
        Relationships: [];
      };
      proposals: {
        Row: {
          id: string;
          organization_id: string;
          number: number;
          client_id: string;
          opportunity_id: string | null;
          title: string;
          language: "es" | "en";
          status: Database["public"]["Enums"]["proposal_status"];
          project_id: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          number?: number;
          client_id: string;
          opportunity_id?: string | null;
          title: string;
          language?: "es" | "en";
          status?: Database["public"]["Enums"]["proposal_status"];
          created_by?: string | null;
        };
        Update: { title?: string; language?: "es" | "en"; status?: Database["public"]["Enums"]["proposal_status"]; opportunity_id?: string | null };
        Relationships: [
          {
            foreignKeyName: "proposals_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "proposals_organization_id_opportunity_id_fkey";
            columns: ["organization_id", "opportunity_id"];
            isOneToOne: false;
            referencedRelation: "opportunities";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      proposal_versions: {
        Row: {
          id: string;
          organization_id: string;
          proposal_id: string;
          version: number;
          status: Database["public"]["Enums"]["proposal_status"];
          content: Json;
          currency: string;
          tax_rate_bps: number;
          valid_until: string | null;
          locked_at: string | null;
          sent_at: string | null;
          sent_by: string | null;
          first_viewed_at: string | null;
          responded_at: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          proposal_id: string;
          version: number;
          status?: Database["public"]["Enums"]["proposal_status"];
          content?: Json;
          currency?: string;
          tax_rate_bps?: number;
          valid_until?: string | null;
          created_by?: string | null;
        };
        Update: {
          status?: Database["public"]["Enums"]["proposal_status"];
          content?: Json;
          tax_rate_bps?: number;
          valid_until?: string | null;
          locked_at?: string | null;
          sent_at?: string | null;
          sent_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "proposal_versions_organization_id_proposal_id_fkey";
            columns: ["organization_id", "proposal_id"];
            isOneToOne: false;
            referencedRelation: "proposals";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      proposal_items: {
        Row: {
          id: string;
          organization_id: string;
          version_id: string;
          position: number;
          name: string;
          description: string | null;
          quantity_hundredths: number;
          unit_price_cents: number;
          line_total_cents: number;
          optional: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          version_id: string;
          position: number;
          name: string;
          description?: string | null;
          quantity_hundredths?: number;
          unit_price_cents: number;
          optional?: boolean;
        };
        Update: never;
        Relationships: [];
      };
      proposal_payment_milestones: {
        Row: { id: string; organization_id: string; version_id: string; position: number; label: string; percent_bps: number; due: string | null };
        Insert: { id?: string; organization_id: string; version_id: string; position: number; label: string; percent_bps: number; due?: string | null };
        Update: never;
        Relationships: [];
      };
      proposal_share_links: {
        Row: {
          id: string;
          organization_id: string;
          version_id: string;
          token: string;
          expires_at: string | null;
          revoked_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: { id?: string; organization_id: string; version_id: string; token: string; expires_at?: string | null; created_by?: string | null };
        Update: { revoked_at?: string | null; expires_at?: string | null };
        Relationships: [];
      };
      proposal_responses: {
        Row: {
          id: string;
          organization_id: string;
          version_id: string;
          decision: "accepted" | "declined";
          signer_name: string;
          signer_email: string;
          signer_title: string | null;
          decline_reason: string | null;
          selected_optional_item_ids: string[];
          subtotal_cents: number | null;
          tax_cents: number | null;
          total_cents: number | null;
          content_hash: string;
          user_agent: string | null;
          ip_address: string | null;
          responded_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      ai_runs: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          feature: string;
          subject_type: string | null;
          subject_id: string | null;
          model: string;
          status: "succeeded" | "failed" | "refused";
          input_tokens: number | null;
          output_tokens: number | null;
          cost_microusd: number | null;
          duration_ms: number | null;
          error: string | null;
          request_id: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          user_id: string;
          feature: string;
          subject_type?: string | null;
          subject_id?: string | null;
          model: string;
          status: "succeeded" | "failed" | "refused";
          input_tokens?: number | null;
          output_tokens?: number | null;
          cost_microusd?: number | null;
          duration_ms?: number | null;
          error?: string | null;
          request_id?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      tasks: {
        Row: {
          id: string;
          organization_id: string;
          project_id: string | null;
          parent_task_id: string | null;
          title: string;
          description: string | null;
          status: Database["public"]["Enums"]["task_status"];
          priority: Database["public"]["Enums"]["task_priority"];
          due_date: string | null;
          estimate_minutes: number | null;
          position: number;
          blocked: boolean;
          blocked_reason: string | null;
          completed_at: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          project_id?: string | null;
          parent_task_id?: string | null;
          title: string;
          description?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          priority?: Database["public"]["Enums"]["task_priority"];
          due_date?: string | null;
          estimate_minutes?: number | null;
          position?: number;
          blocked?: boolean;
          blocked_reason?: string | null;
          created_by?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["tasks"]["Insert"], "organization_id" | "id" | "created_by">>;
        Relationships: [
          {
            foreignKeyName: "tasks_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      task_assignees: {
        Row: { organization_id: string; task_id: string; user_id: string; assigned_by: string | null; assigned_at: string };
        Insert: { organization_id: string; task_id: string; user_id: string; assigned_by?: string | null };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "task_assignees_organization_id_task_id_fkey";
            columns: ["organization_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      task_comments: {
        Row: { id: string; organization_id: string; task_id: string; author_id: string | null; body: string; created_at: string; edited_at: string | null };
        Insert: { id?: string; organization_id: string; task_id: string; author_id?: string | null; body: string };
        Update: { body?: string; edited_at?: string | null };
        Relationships: [
          {
            foreignKeyName: "task_comments_organization_id_task_id_fkey";
            columns: ["organization_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      task_events: {
        Row: { id: number; organization_id: string; task_id: string; actor_id: string | null; kind: string; detail: Json | null; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      project_expenses: {
        Row: {
          id: string;
          organization_id: string;
          project_id: string;
          spent_on: string;
          description: string;
          vendor: string | null;
          category: Database["public"]["Enums"]["expense_category"];
          amount_cents: number;
          currency: string;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          project_id: string;
          spent_on: string;
          description: string;
          vendor?: string | null;
          category?: Database["public"]["Enums"]["expense_category"];
          amount_cents: number;
          currency?: string;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["project_expenses"]["Insert"], "organization_id" | "project_id">>;
        Relationships: [];
      };
      events: {
        Row: {
          id: string;
          organization_id: string;
          title: string;
          starts_at: string;
          ends_at: string;
          all_day: boolean;
          location: string | null;
          meeting_url: string | null;
          notes: string | null;
          client_id: string | null;
          project_id: string | null;
          is_private: boolean;
          created_by: string | null;
          google_event_id: string | null;
          google_owner_id: string | null;
          invite_sent_at: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          title: string;
          starts_at: string;
          ends_at: string;
          all_day?: boolean;
          location?: string | null;
          meeting_url?: string | null;
          notes?: string | null;
          client_id?: string | null;
          project_id?: string | null;
          is_private?: boolean;
          created_by?: string | null;
          google_event_id?: string | null;
          google_owner_id?: string | null;
          invite_sent_at?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["events"]["Insert"], "organization_id" | "id" | "created_by">>;
        Relationships: [
          {
            foreignKeyName: "events_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "events_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      event_attendees: {
        Row: { organization_id: string; event_id: string; user_id: string; added_at: string };
        Insert: { organization_id: string; event_id: string; user_id: string };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "event_attendees_organization_id_event_id_fkey";
            columns: ["organization_id", "event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      calendar_connections: {
        Row: {
          user_id: string;
          provider: string;
          google_email: string | null;
          status: "connected" | "needs_reconnect";
          connected_at: string;
          last_synced_at: string | null;
          last_error: string | null;
          can_write: boolean;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      event_guests: {
        Row: { id: string; organization_id: string; event_id: string; email: string; name: string | null; contact_id: string | null; added_at: string };
        Insert: { id?: string; organization_id: string; event_id: string; email: string; name?: string | null; contact_id?: string | null };
        Update: never;
        Relationships: [];
      };
      invoices: {
        Row: {
          id: string;
          organization_id: string;
          number: number | null;
          status: Database["public"]["Enums"]["invoice_status"];
          client_id: string;
          project_id: string | null;
          proposal_id: string | null;
          proposal_milestone_id: string | null;
          retainer_id: string | null;
          period_start: string | null;
          language: "es" | "en";
          currency: string;
          tax_rate_bps: number;
          subtotal_cents: number;
          tax_cents: number;
          total_cents: number;
          paid_cents: number;
          issue_date: string | null;
          due_date: string | null;
          client_note: string | null;
          internal_note: string | null;
          fiscal_number: string | null;
          fiscal_date: string | null;
          public_token: string | null;
          link_revoked_at: string | null;
          sent_at: string | null;
          first_viewed_at: string | null;
          void_reason: string | null;
          voided_at: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          project_id?: string | null;
          language?: "es" | "en";
          currency?: string;
          tax_rate_bps?: number;
          issue_date?: string | null;
          due_date?: string | null;
          client_note?: string | null;
          internal_note?: string | null;
          created_by?: string | null;
        };
        Update: {
          client_id?: string;
          project_id?: string | null;
          language?: "es" | "en";
          currency?: string;
          tax_rate_bps?: number;
          issue_date?: string | null;
          due_date?: string | null;
          client_note?: string | null;
          internal_note?: string | null;
          fiscal_number?: string | null;
          fiscal_date?: string | null;
          link_revoked_at?: string | null;
          sent_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "invoices_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "invoices_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      invoice_items: {
        Row: { id: string; organization_id: string; invoice_id: string; position: number; description: string; quantity_hundredths: number; unit_price_cents: number; line_total_cents: number };
        Insert: { id?: string; organization_id: string; invoice_id: string; position: number; description: string; quantity_hundredths?: number; unit_price_cents: number };
        Update: { position?: number; description?: string; quantity_hundredths?: number; unit_price_cents?: number };
        Relationships: [];
      };
      invoice_payments: {
        Row: {
          id: string;
          organization_id: string;
          invoice_id: string;
          paid_on: string;
          amount_cents: number;
          method: Database["public"]["Enums"]["payment_method"];
          reference: string | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          invoice_id: string;
          paid_on: string;
          amount_cents: number;
          method?: Database["public"]["Enums"]["payment_method"];
          reference?: string | null;
          note?: string | null;
          created_by?: string | null;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "invoice_payments_organization_id_invoice_id_fkey";
            columns: ["organization_id", "invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      retainers: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          project_id: string | null;
          title: string;
          amount_cents: number;
          currency: string;
          tax_rate_bps: number;
          language: "es" | "en";
          day_of_month: number;
          due_days: number;
          starts_on: string;
          ends_on: string | null;
          active: boolean;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          project_id?: string | null;
          title: string;
          amount_cents: number;
          currency?: string;
          tax_rate_bps?: number;
          language?: "es" | "en";
          day_of_month?: number;
          due_days?: number;
          starts_on: string;
          ends_on?: string | null;
          active?: boolean;
          created_by?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["retainers"]["Insert"], "organization_id" | "id">>;
        Relationships: [
          {
            foreignKeyName: "retainers_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "retainers_organization_id_project_id_fkey";
            columns: ["organization_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      shopify_updates: {
        Row: {
          id: string;
          source: "merchant" | "developer";
          url: string;
          title: string;
          published_at: string;
          categories: string[];
          content: string;
          content_hash: string;
          retrieved_at: string;
          analysis: Json | null;
          analysis_hash: string | null;
          analyzed_at: string | null;
          analysis_error: string | null;
          urgency: "critical" | "high" | "normal" | "low" | null;
          kind: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          source: "merchant" | "developer";
          url: string;
          title: string;
          published_at: string;
          categories?: string[];
          content?: string;
          content_hash: string;
          retrieved_at?: string;
          analysis?: Json | null;
          analysis_hash?: string | null;
          analyzed_at?: string | null;
          analysis_error?: string | null;
          urgency?: "critical" | "high" | "normal" | "low" | null;
          kind?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["shopify_updates"]["Insert"]>;
        Relationships: [];
      };
      job_runs: {
        Row: { id: number; kind: string; status: "running" | "succeeded" | "partial" | "failed"; started_at: string; finished_at: string | null; stats: Json; error: string | null };
        Insert: { kind: string; status?: "running" | "succeeded" | "partial" | "failed"; started_at?: string; finished_at?: string | null; stats?: Json; error?: string | null };
        Update: Partial<Database["public"]["Tables"]["job_runs"]["Insert"]>;
        Relationships: [];
      };
      client_stores: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          domain: string;
          plan: string;
          markets: string[];
          business_model: string;
          storefront: string;
          theme_name: string | null;
          apps: string[];
          api_version: string | null;
          custom_apps: string | null;
          goals: string | null;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          client_id: string;
          domain: string;
          plan?: string;
          markets?: string[];
          business_model?: string;
          storefront?: string;
          theme_name?: string | null;
          apps?: string[];
          api_version?: string | null;
          custom_apps?: string | null;
          goals?: string | null;
          notes?: string | null;
          created_by?: string | null;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["client_stores"]["Insert"], "organization_id" | "id">>;
        Relationships: [
          {
            foreignKeyName: "client_stores_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      shopify_matches: {
        Row: {
          id: string;
          organization_id: string;
          update_id: string;
          store_id: string;
          relevance: "high" | "medium" | "low";
          reasons: string;
          opportunity: string | null;
          value_estimate: string | null;
          effort_estimate: string | null;
          estimate_cents: number | null;
          outreach_es: string | null;
          outreach_en: string | null;
          status: "new" | "reviewing" | "proposed" | "dismissed" | "done";
          task_id: string | null;
          deal_id: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          update_id: string;
          store_id: string;
          relevance: "high" | "medium" | "low";
          reasons: string;
          opportunity?: string | null;
          value_estimate?: string | null;
          effort_estimate?: string | null;
          estimate_cents?: number | null;
          outreach_es?: string | null;
          outreach_en?: string | null;
          status?: "new" | "reviewing" | "proposed" | "dismissed" | "done";
        };
        Update: { status?: "new" | "reviewing" | "proposed" | "dismissed" | "done"; task_id?: string | null; deal_id?: string | null };
        Relationships: [
          {
            foreignKeyName: "shopify_matches_update_id_fkey";
            columns: ["update_id"];
            isOneToOne: false;
            referencedRelation: "shopify_updates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "shopify_matches_organization_id_store_id_fkey";
            columns: ["organization_id", "store_id"];
            isOneToOne: false;
            referencedRelation: "client_stores";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      shopify_reviews: {
        Row: { organization_id: string; update_id: string; reviewed_at: string; stores_checked: number; matches: number };
        Insert: { organization_id: string; update_id: string; reviewed_at?: string; stores_checked?: number; matches?: number };
        Update: never;
        Relationships: [];
      };
      shopify_briefings: {
        Row: { id: string; organization_id: string; week_start: string; content: Json; created_at: string };
        Insert: { id?: string; organization_id: string; week_start: string; content: Json };
        Update: never;
        Relationships: [];
      };
      shopify_playbooks: {
        Row: { organization_id: string; content: string; updated_by: string | null; updated_at: string };
        Insert: { organization_id: string; content?: string; updated_by?: string | null };
        Update: { content?: string; updated_by?: string | null };
        Relationships: [];
      };
      store_blueprints: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          store_id: string | null;
          brief: Json;
          status: "researching" | "writing" | "ready" | "failed";
          research: Json | null;
          content: Json | null;
          sources: Json;
          error: string | null;
          cost_microusd: number | null;
          searches: number | null;
          duration_ms: number | null;
          created_by: string | null;
          created_at: string;
          finished_at: string | null;
        };
        Insert: { id?: string; organization_id: string; client_id: string; store_id?: string | null; brief: Json; created_by?: string | null };
        Update: {
          status?: "researching" | "writing" | "ready" | "failed";
          research?: Json | null;
          content?: Json | null;
          sources?: Json;
          error?: string | null;
          cost_microusd?: number | null;
          searches?: number | null;
          duration_ms?: number | null;
          finished_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_blueprints_organization_id_client_id_fkey";
            columns: ["organization_id", "client_id"];
            isOneToOne: false;
            referencedRelation: "clients";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      store_blueprint_tasks: {
        Row: { organization_id: string; blueprint_id: string; checklist_index: number; task_id: string; created_at: string };
        Insert: { organization_id: string; blueprint_id: string; checklist_index: number; task_id: string };
        Update: never;
        Relationships: [];
      };
      team_calendars: {
        Row: { id: string; organization_id: string; connection_user_id: string; calendar_id: string; label: string; created_by: string | null } & Timestamps;
        Insert: { id?: string; organization_id: string; connection_user_id: string; calendar_id: string; label: string; created_by?: string | null };
        Update: never;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      issue_invoice: { Args: { p_invoice: string; p_issue_date?: string | null; p_due_date?: string | null }; Returns: number };
      void_invoice: { Args: { p_invoice: string; p_reason: string }; Returns: undefined };
      create_schedule_invoices: { Args: { p_proposal: string }; Returns: number };
      generate_retainer_invoices: { Args: { p_org: string }; Returns: number };
      get_shared_invoice: { Args: { p_token: string }; Returns: Json };
      mark_shared_invoice_viewed: { Args: { p_token: string }; Returns: undefined };
      team_calendar_sources: {
        Args: { p_org: string };
        Returns: { id: string; calendar_id: string; label: string; connection_user_id: string; connection_status: string; token_ciphertext: string | null }[];
      };
      save_calendar_connection: { Args: { p_google_email: string; p_token_ciphertext: string; p_can_write?: boolean }; Returns: undefined };
      calendar_token: { Args: Record<string, never>; Returns: string | null };
      set_calendar_status: { Args: { p_status: "connected" | "needs_reconnect"; p_error?: string | null }; Returns: undefined };
      disconnect_calendar: { Args: Record<string, never>; Returns: undefined };
      get_shared_proposal: { Args: { p_token: string }; Returns: Json };
      mark_shared_proposal_viewed: { Args: { p_token: string }; Returns: undefined };
      respond_to_shared_proposal: {
        Args: {
          p_token: string;
          p_decision: string;
          p_signer_name: string;
          p_signer_email: string;
          p_signer_title?: string | null;
          p_decline_reason?: string | null;
          p_selected_optional?: string[];
          p_user_agent?: string | null;
          p_ip?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: {
      org_role: "admin" | "project_manager" | "team" | "finance" | "marketing";
      client_status: "prospect" | "active" | "inactive";
      project_status: "planning" | "active" | "on_hold" | "completed" | "cancelled";
      split_role: "origination" | "delivery";
      stage_kind: "open" | "won" | "lost";
      origination_kind: "partner" | "gufi" | "none";
      proposal_status: "draft" | "sent" | "viewed" | "accepted" | "declined" | "expired" | "superseded";
      task_status: "backlog" | "todo" | "in_progress" | "review" | "done";
      task_priority: "low" | "medium" | "high" | "urgent";
      expense_category: "software" | "contractor" | "advertising" | "hosting" | "assets" | "travel" | "other";
      lead_source: "referral" | "partner" | "website" | "outbound" | "marketing" | "existing_client" | "other";
      activity_kind: "note" | "call" | "email" | "meeting" | "stage_change";
      invoice_status: "draft" | "issued" | "void";
      payment_method: "transfer" | "yappy" | "card" | "cash" | "check" | "other";
    };
    CompositeTypes: { [_ in never]: never };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
export type Enums<T extends keyof Database["public"]["Enums"]> = Database["public"]["Enums"][T];
