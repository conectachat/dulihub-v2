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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          occurred_at: string
          opportunity_id: string | null
          organization_id: string
          person_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          occurred_at?: string
          opportunity_id?: string | null
          organization_id: string
          person_id: string
          type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          occurred_at?: string
          opportunity_id?: string | null
          organization_id?: string
          person_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      claude_runner_grants: {
        Row: {
          created_at: string
          owner_id: string
          runner_user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          owner_id: string
          runner_user_id: string
        }
        Update: {
          created_at?: string
          owner_id?: string
          runner_user_id?: string
        }
        Relationships: []
      }
      claude_runner_status: {
        Row: {
          last_seen_at: string
          runner_user_id: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          last_seen_at: string
          runner_user_id: string
          version?: string | null
        }
        Update: {
          last_seen_at?: string
          runner_user_id?: string
          version?: string | null
        }
        Relationships: []
      }
      contract_templates: {
        Row: {
          body: NonNullable<Json>
          created_at: string
          id: string
          method_phrases: NonNullable<Json>
          organization_id: string
          signer_email: string | null
          signer_name: string | null
          signer_title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: NonNullable<Json>
          created_at?: string
          id?: string
          method_phrases?: NonNullable<Json>
          organization_id: string
          signer_email?: string | null
          signer_name?: string | null
          signer_title?: string | null
          updated_at?: string
        }
        Update: {
          body?: NonNullable<Json>
          created_at?: string
          id?: string
          method_phrases?: NonNullable<Json>
          organization_id?: string
          signer_email?: string | null
          signer_name?: string | null
          signer_title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_versions: {
        Row: {
          body: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          number: number
          opportunity_id: string
          organization_id: string
          person_updated_at: string
          plan_response_id: string
          status: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          number: number
          opportunity_id: string
          organization_id: string
          person_updated_at: string
          plan_response_id: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          number?: number
          opportunity_id?: string
          organization_id?: string
          person_updated_at?: string
          plan_response_id?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contract_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_versions_opportunity_same_org"
            columns: ["opportunity_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "contract_versions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_versions_response_same_org"
            columns: ["plan_response_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "payment_plan_responses"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "contract_versions_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_messages: {
        Row: {
          conversation_id: string
          created_at: string
          error: string | null
          id: string
          organization_id: string
          role: string
          status: string
          text: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          error?: string | null
          id?: string
          organization_id: string
          role: string
          status: string
          text?: string
          updated_at?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          error?: string | null
          id?: string
          organization_id?: string
          role?: string
          status?: string
          text?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_messages_conversation_id_organization_id_fkey"
            columns: ["conversation_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      conversations: {
        Row: {
          claude_session_id: string | null
          client_folder: string
          created_at: string
          id: string
          organization_id: string
          project_id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claude_session_id?: string | null
          client_folder: string
          created_at?: string
          id?: string
          organization_id: string
          project_id: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          claude_session_id?: string | null
          client_folder?: string
          created_at?: string
          id?: string
          organization_id?: string
          project_id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_project_id_organization_id_fkey"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deleted_rows: {
        Row: {
          deleted_at: string
          id: string
          organization_id: string
          tabela: string
        }
        ComputedFields: never
        Insert: {
          deleted_at?: string
          id: string
          organization_id: string
          tabela: string
        }
        Update: {
          deleted_at?: string
          id?: string
          organization_id?: string
          tabela?: string
        }
        Relationships: []
      }
      document_files: {
        Row: {
          file_name: string
          id: string
          mime_type: string | null
          organization_id: string
          project_document_id: string
          project_id: string
          rejection_reason: string | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          size_bytes: number | null
          storage_path: string
          updated_at: string
          uploaded_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          file_name: string
          id?: string
          mime_type?: string | null
          organization_id: string
          project_document_id: string
          project_id: string
          rejection_reason?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          size_bytes?: number | null
          storage_path: string
          updated_at?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          file_name?: string
          id?: string
          mime_type?: string | null
          organization_id?: string
          project_document_id?: string
          project_id?: string
          rejection_reason?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          size_bytes?: number | null
          storage_path?: string
          updated_at?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "document_files_folder_same_project"
            columns: ["project_document_id", "project_id"]
            isOneToOne: false
            referencedRelation: "project_documents"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "document_files_project_same_org"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "document_files_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      document_types: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          organization_id: string
          parent_id: string | null
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          organization_id: string
          parent_id?: string | null
          position?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          organization_id?: string
          parent_id?: string | null
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_types_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_types_parent_same_org"
            columns: ["parent_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "document_types"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      files: {
        Row: {
          bucket: string
          category: string
          created_at: string
          filename: string
          id: string
          mime_type: string | null
          opportunity_id: string | null
          organization_id: string
          path: string
          person_id: string
          size_bytes: number | null
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          bucket: string
          category?: string
          created_at?: string
          filename: string
          id?: string
          mime_type?: string | null
          opportunity_id?: string | null
          organization_id: string
          path: string
          person_id: string
          size_bytes?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          bucket?: string
          category?: string
          created_at?: string
          filename?: string
          id?: string
          mime_type?: string | null
          opportunity_id?: string | null
          organization_id?: string
          path?: string
          person_id?: string
          size_bytes?: number | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "files_opportunity_same_org"
            columns: ["opportunity_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "files_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "files_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      installment_files: {
        Row: {
          created_at: string
          filename: string
          id: string
          installment_id: string
          kind: string
          mime_type: string | null
          organization_id: string
          size_bytes: number | null
          storage_path: string
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          filename: string
          id?: string
          installment_id: string
          kind?: string
          mime_type?: string | null
          organization_id: string
          size_bytes?: number | null
          storage_path: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          filename?: string
          id?: string
          installment_id?: string
          kind?: string
          mime_type?: string | null
          organization_id?: string
          size_bytes?: number | null
          storage_path?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "installment_files_installment_same_org"
            columns: ["installment_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "installments"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "installment_files_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      installments: {
        Row: {
          amount: number
          created_at: string
          due_on: string
          id: string
          method: string
          notes: string | null
          number: number
          organization_id: string
          paid_on: string | null
          paid_rate: number | null
          receivable_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          due_on: string
          id?: string
          method?: string
          notes?: string | null
          number: number
          organization_id: string
          paid_on?: string | null
          paid_rate?: number | null
          receivable_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          due_on?: string
          id?: string
          method?: string
          notes?: string | null
          number?: number
          organization_id?: string
          paid_on?: string | null
          paid_rate?: number | null
          receivable_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "installments_receivable_same_org"
            columns: ["receivable_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "receivables"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      notes: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          opportunity_id: string | null
          organization_id: string
          person_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id?: string | null
          organization_id: string
          person_id: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id?: string | null
          organization_id?: string
          person_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_opportunity_id_fkey"
            columns: ["opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      opportunities: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          expected_close_date: string | null
          id: string
          lost_reason: string | null
          organization_id: string
          owner_id: string | null
          person_id: string
          pipeline_id: string
          probability: number | null
          source: string | null
          stage_id: string
          status: Database["public"]["Enums"]["opportunity_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          expected_close_date?: string | null
          id?: string
          lost_reason?: string | null
          organization_id: string
          owner_id?: string | null
          person_id: string
          pipeline_id: string
          probability?: number | null
          source?: string | null
          stage_id: string
          status?: Database["public"]["Enums"]["opportunity_status"]
          title: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          expected_close_date?: string | null
          id?: string
          lost_reason?: string | null
          organization_id?: string
          owner_id?: string | null
          person_id?: string
          pipeline_id?: string
          probability?: number | null
          source?: string | null
          stage_id?: string
          status?: Database["public"]["Enums"]["opportunity_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunities_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_owner_membro"
            columns: ["organization_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "opportunities_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "opportunities_pipeline_same_org"
            columns: ["pipeline_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "opportunities_stage_same_pipeline"
            columns: ["stage_id", "pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["id", "pipeline_id"]
          },
        ]
      }
      opportunity_items: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          currency: string
          id: string
          opportunity_id: string
          organization_id: string
          position: number
          updated_at: string
          visa_name: string
          visa_type_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          currency: string
          id?: string
          opportunity_id: string
          organization_id: string
          position?: number
          updated_at?: string
          visa_name: string
          visa_type_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          opportunity_id?: string
          organization_id?: string
          position?: number
          updated_at?: string
          visa_name?: string
          visa_type_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_items_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_items_opportunity_same_org"
            columns: ["opportunity_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "opportunity_items_visa_type_same_org"
            columns: ["visa_type_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "visa_types"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      opportunity_participants: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          opportunity_id: string
          organization_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id: string
          organization_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id?: string
          organization_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_participants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_participants_membro"
            columns: ["organization_id", "user_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "opportunity_participants_opportunity_same_org"
            columns: ["opportunity_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["member_role"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          organization_id: string
          role?: Database["public"]["Enums"]["member_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["member_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          address_city: string | null
          address_complement: string | null
          address_country: string | null
          address_district: string | null
          address_number: string | null
          address_postal_code: string | null
          address_state: string | null
          address_street: string | null
          created_at: string
          email: string | null
          id: string
          is_test: boolean
          legal_name: string | null
          logo_url: string | null
          name: string
          phone: string | null
          phone_country_code: string | null
          primary_color: string | null
          secondary_color: string | null
          slug: string
          tax_id: string | null
          type: Database["public"]["Enums"]["organization_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_city?: string | null
          address_complement?: string | null
          address_country?: string | null
          address_district?: string | null
          address_number?: string | null
          address_postal_code?: string | null
          address_state?: string | null
          address_street?: string | null
          created_at?: string
          email?: string | null
          id?: string
          is_test?: boolean
          legal_name?: string | null
          logo_url?: string | null
          name: string
          phone?: string | null
          phone_country_code?: string | null
          primary_color?: string | null
          secondary_color?: string | null
          slug?: string
          tax_id?: string | null
          type?: Database["public"]["Enums"]["organization_type"]
          updated_at?: string
        }
        Update: {
          address_city?: string | null
          address_complement?: string | null
          address_country?: string | null
          address_district?: string | null
          address_number?: string | null
          address_postal_code?: string | null
          address_state?: string | null
          address_street?: string | null
          created_at?: string
          email?: string | null
          id?: string
          is_test?: boolean
          legal_name?: string | null
          logo_url?: string | null
          name?: string
          phone?: string | null
          phone_country_code?: string | null
          primary_color?: string | null
          secondary_color?: string | null
          slug?: string
          tax_id?: string | null
          type?: Database["public"]["Enums"]["organization_type"]
          updated_at?: string
        }
        Relationships: []
      }
      payment_plan_installments: {
        Row: {
          amount: number
          created_at: string
          due_on: string
          id: string
          number: number
          organization_id: string
          part_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          due_on: string
          id?: string
          number: number
          organization_id: string
          part_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          due_on?: string
          id?: string
          number?: number
          organization_id?: string
          part_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_plan_installments_part_same_org"
            columns: ["part_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "payment_plan_parts"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      payment_plan_parts: {
        Row: {
          created_at: string
          currency: string
          id: string
          installments_count: number
          label: string
          method: string
          organization_id: string
          plan_id: string
          position: number
          total: number
          updated_at: string
          usd_equivalent: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency: string
          id?: string
          installments_count: number
          label: string
          method: string
          organization_id: string
          plan_id: string
          position: number
          total: number
          updated_at?: string
          usd_equivalent?: number | null
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          installments_count?: number
          label?: string
          method?: string
          organization_id?: string
          plan_id?: string
          position?: number
          total?: number
          updated_at?: string
          usd_equivalent?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_plan_parts_plan_same_org"
            columns: ["plan_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "payment_plans"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      payment_plan_responses: {
        Row: {
          answered_at: string
          answered_by: string | null
          answered_by_name: string | null
          created_at: string
          decision: string
          id: string
          organization_id: string
          plan_id: string
          reason: string | null
          registration_form_id: string | null
          snapshot: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          answered_by?: string | null
          answered_by_name?: string | null
          created_at?: string
          decision: string
          id?: string
          organization_id: string
          plan_id: string
          reason?: string | null
          registration_form_id?: string | null
          snapshot: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          answered_at?: string
          answered_by?: string | null
          answered_by_name?: string | null
          created_at?: string
          decision?: string
          id?: string
          organization_id?: string
          plan_id?: string
          reason?: string | null
          registration_form_id?: string | null
          snapshot?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_plan_responses_answered_by_fkey"
            columns: ["answered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_plan_responses_form_same_org"
            columns: ["registration_form_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "registration_forms"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "payment_plan_responses_plan_same_org"
            columns: ["plan_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "payment_plans"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      payment_plans: {
        Row: {
          charges_created_at: string | null
          created_at: string
          created_by: string | null
          id: string
          opportunity_id: string
          organization_id: string
          reference_rate: number | null
          reference_rate_note: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          charges_created_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id: string
          organization_id: string
          reference_rate?: number | null
          reference_rate_note?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          charges_created_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id?: string
          organization_id?: string
          reference_rate?: number | null
          reference_rate_note?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_plans_opportunity_same_org"
            columns: ["opportunity_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "payment_plans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      people: {
        Row: {
          address_city: string | null
          address_complement: string | null
          address_country: string | null
          address_district: string | null
          address_number: string | null
          address_postal_code: string | null
          address_state: string | null
          address_street: string | null
          assigned_organization_id: string | null
          birth_date: string | null
          birthplace: string | null
          client_since: string | null
          company: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          email: string | null
          extra_phones: NonNullable<Json>
          full_name: string
          gender: string | null
          id: string
          job_title: string | null
          legacy_id: string | null
          lifecycle_stage: Database["public"]["Enums"]["person_lifecycle_stage"]
          marital_status: string | null
          national_id: string | null
          national_id_issuer: string | null
          nationality: string | null
          notes: string | null
          organization_id: string
          owner_id: string | null
          partner_organization_id: string | null
          phone: string | null
          phone_country_code: string | null
          tax_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          address_city?: string | null
          address_complement?: string | null
          address_country?: string | null
          address_district?: string | null
          address_number?: string | null
          address_postal_code?: string | null
          address_state?: string | null
          address_street?: string | null
          assigned_organization_id?: string | null
          birth_date?: string | null
          birthplace?: string | null
          client_since?: string | null
          company?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          extra_phones?: NonNullable<Json>
          full_name: string
          gender?: string | null
          id?: string
          job_title?: string | null
          legacy_id?: string | null
          lifecycle_stage?: Database["public"]["Enums"]["person_lifecycle_stage"]
          marital_status?: string | null
          national_id?: string | null
          national_id_issuer?: string | null
          nationality?: string | null
          notes?: string | null
          organization_id: string
          owner_id?: string | null
          partner_organization_id?: string | null
          phone?: string | null
          phone_country_code?: string | null
          tax_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          address_city?: string | null
          address_complement?: string | null
          address_country?: string | null
          address_district?: string | null
          address_number?: string | null
          address_postal_code?: string | null
          address_state?: string | null
          address_street?: string | null
          assigned_organization_id?: string | null
          birth_date?: string | null
          birthplace?: string | null
          client_since?: string | null
          company?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          extra_phones?: NonNullable<Json>
          full_name?: string
          gender?: string | null
          id?: string
          job_title?: string | null
          legacy_id?: string | null
          lifecycle_stage?: Database["public"]["Enums"]["person_lifecycle_stage"]
          marital_status?: string | null
          national_id?: string | null
          national_id_issuer?: string | null
          nationality?: string | null
          notes?: string | null
          organization_id?: string
          owner_id?: string | null
          partner_organization_id?: string | null
          phone?: string | null
          phone_country_code?: string | null
          tax_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "people_assigned_organization_id_fkey"
            columns: ["assigned_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_owner_membro"
            columns: ["organization_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "people_parceiro_fk"
            columns: ["partner_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "people_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      person_dependents: {
        Row: {
          birth_country: string
          birth_date: string
          created_at: string
          full_name: string
          id: string
          organization_id: string
          person_id: string
          position: number
          relationship: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          birth_country: string
          birth_date: string
          created_at?: string
          full_name: string
          id?: string
          organization_id: string
          person_id: string
          position?: number
          relationship: string
          updated_at?: string
        }
        Update: {
          birth_country?: string
          birth_date?: string
          created_at?: string
          full_name?: string
          id?: string
          organization_id?: string
          person_id?: string
          position?: number
          relationship?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_dependents_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      person_participants: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          person_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          person_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          person_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_participants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_participants_membro"
            columns: ["organization_id", "user_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
          {
            foreignKeyName: "person_participants_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      person_tags: {
        Row: {
          created_at: string
          organization_id: string
          person_id: string
          tag_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          person_id: string
          tag_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          person_id?: string
          tag_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_tags_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "person_tags_tag_same_org"
            columns: ["tag_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      pipeline_stages: {
        Row: {
          created_at: string
          id: string
          is_lost: boolean
          is_won: boolean
          name: string
          organization_id: string
          pipeline_id: string
          position: number
          probability: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_lost?: boolean
          is_won?: boolean
          name: string
          organization_id: string
          pipeline_id: string
          position?: number
          probability?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_lost?: boolean
          is_won?: boolean
          name?: string
          organization_id?: string
          pipeline_id?: string
          position?: number
          probability?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_pipeline_id_fkey"
            columns: ["pipeline_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pipeline_stages_pipeline_same_org"
            columns: ["pipeline_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "pipelines"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      pipelines: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          name: string
          organization_id: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          organization_id: string
          position?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          organization_id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipelines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string
          full_name: string | null
          id: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      project_documents: {
        Row: {
          created_at: string
          deadline_on: string | null
          id: string
          is_required: boolean
          name: string
          organization_id: string
          parent_id: string | null
          position: number
          project_id: string
          resolved_at: string | null
          resolved_by: string | null
          source_document_type_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deadline_on?: string | null
          id?: string
          is_required?: boolean
          name: string
          organization_id: string
          parent_id?: string | null
          position?: number
          project_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          source_document_type_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          deadline_on?: string | null
          id?: string
          is_required?: boolean
          name?: string
          organization_id?: string
          parent_id?: string | null
          position?: number
          project_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          source_document_type_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_documents_parent_same_project"
            columns: ["parent_id", "project_id"]
            isOneToOne: false
            referencedRelation: "project_documents"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "project_documents_project_same_org"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "project_documents_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_documents_source_document_type_id_fkey"
            columns: ["source_document_type_id"]
            isOneToOne: false
            referencedRelation: "document_types"
            referencedColumns: ["id"]
          },
        ]
      }
      project_page_updates: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          organization_id: string
          page_id: string
          update: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: never
          organization_id: string
          page_id: string
          update: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: never
          organization_id?: string
          page_id?: string
          update?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_page_updates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_page_updates_page_same_org"
            columns: ["page_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "project_pages"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      project_pages: {
        Row: {
          content: Json | null
          created_at: string
          id: string
          kind: string
          organization_id: string
          project_id: string
          snapshot: string | null
          snapshot_version: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content?: Json | null
          created_at?: string
          id?: string
          kind: string
          organization_id: string
          project_id: string
          snapshot?: string | null
          snapshot_version?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: Json | null
          created_at?: string
          id?: string
          kind?: string
          organization_id?: string
          project_id?: string
          snapshot?: string | null
          snapshot_version?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "project_pages_project_same_org"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "project_pages_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      project_stages: {
        Row: {
          completed_on: string | null
          created_at: string
          due_on: string | null
          estimated_days: number | null
          id: string
          is_required: boolean
          name: string
          organization_id: string
          parent_id: string | null
          position: number
          project_id: string
          source_stage_id: string | null
          started_on: string | null
          status_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_on?: string | null
          created_at?: string
          due_on?: string | null
          estimated_days?: number | null
          id?: string
          is_required?: boolean
          name: string
          organization_id: string
          parent_id?: string | null
          position?: number
          project_id: string
          source_stage_id?: string | null
          started_on?: string | null
          status_id: string
          updated_at?: string
        }
        Update: {
          completed_on?: string | null
          created_at?: string
          due_on?: string | null
          estimated_days?: number | null
          id?: string
          is_required?: boolean
          name?: string
          organization_id?: string
          parent_id?: string | null
          position?: number
          project_id?: string
          source_stage_id?: string | null
          started_on?: string | null
          status_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_stages_parent_same_project"
            columns: ["parent_id", "project_id"]
            isOneToOne: false
            referencedRelation: "project_stages"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "project_stages_project_same_org"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "project_stages_source_stage_id_fkey"
            columns: ["source_stage_id"]
            isOneToOne: false
            referencedRelation: "visa_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_stages_status_same_org"
            columns: ["status_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "stage_statuses"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      projects: {
        Row: {
          created_at: string
          created_by: string | null
          decided_on: string | null
          expected_on: string | null
          filed_on: string | null
          id: string
          opportunity_id: string | null
          opportunity_item_id: string | null
          organization_id: string
          person_id: string
          priority_date: string | null
          rfe_answered_on: string | null
          rfe_due_on: string | null
          rfe_received_on: string | null
          started_on: string
          status: string
          title: string
          updated_at: string
          uscis_receipt_number: string | null
          visa_type_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decided_on?: string | null
          expected_on?: string | null
          filed_on?: string | null
          id?: string
          opportunity_id?: string | null
          opportunity_item_id?: string | null
          organization_id: string
          person_id: string
          priority_date?: string | null
          rfe_answered_on?: string | null
          rfe_due_on?: string | null
          rfe_received_on?: string | null
          started_on?: string
          status?: string
          title: string
          updated_at?: string
          uscis_receipt_number?: string | null
          visa_type_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decided_on?: string | null
          expected_on?: string | null
          filed_on?: string | null
          id?: string
          opportunity_id?: string | null
          opportunity_item_id?: string | null
          organization_id?: string
          person_id?: string
          priority_date?: string | null
          rfe_answered_on?: string | null
          rfe_due_on?: string | null
          rfe_received_on?: string | null
          started_on?: string
          status?: string
          title?: string
          updated_at?: string
          uscis_receipt_number?: string | null
          visa_type_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_item_do_mesmo_negocio"
            columns: ["opportunity_item_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunity_items"
            referencedColumns: ["id", "opportunity_id"]
          },
          {
            foreignKeyName: "projects_item_same_org"
            columns: ["opportunity_item_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunity_items"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "projects_opportunity_same_org"
            columns: ["opportunity_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "projects_opportunity_same_person"
            columns: ["opportunity_id", "person_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["id", "person_id"]
          },
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "projects_visa_same_org"
            columns: ["visa_type_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "visa_types"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      receivable_changes: {
        Row: {
          after: Json | null
          before: Json | null
          changed_at: string
          changed_by: string | null
          changed_by_email: string
          id: string
          installment_id: string | null
          operation: string
          organization_id: string
          person_id: string | null
          receivable_id: string
          seq: number
        }
        ComputedFields: never
        Insert: {
          after?: Json | null
          before?: Json | null
          changed_at?: string
          changed_by?: string | null
          changed_by_email: string
          id?: string
          installment_id?: string | null
          operation: string
          organization_id: string
          person_id?: string | null
          receivable_id: string
          seq?: never
        }
        Update: {
          after?: Json | null
          before?: Json | null
          changed_at?: string
          changed_by?: string | null
          changed_by_email?: string
          id?: string
          installment_id?: string | null
          operation?: string
          organization_id?: string
          person_id?: string | null
          receivable_id?: string
          seq?: never
        }
        Relationships: []
      }
      receivables: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          currency: string
          id: string
          list_amount: number | null
          notes: string | null
          organization_id: string
          payment_plan_part_id: string | null
          person_id: string
          project_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          list_amount?: number | null
          notes?: string | null
          organization_id: string
          payment_plan_part_id?: string | null
          person_id: string
          project_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          list_amount?: number | null
          notes?: string | null
          organization_id?: string
          payment_plan_part_id?: string | null
          person_id?: string
          project_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "receivables_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_payment_plan_part_same_org"
            columns: ["payment_plan_part_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "payment_plan_parts"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "receivables_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "receivables_project_same_org"
            columns: ["project_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      registration_forms: {
        Row: {
          answers: Json | null
          cancelled_at: string | null
          closed_at: string | null
          consent_text: string | null
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          mode: string
          organization_id: string
          payment_plan_id: string | null
          person_id: string
          previous: Json | null
          reviewed_at: string | null
          reviewed_by: string | null
          submitted_at: string | null
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: Json | null
          cancelled_at?: string | null
          closed_at?: string | null
          consent_text?: string | null
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          mode?: string
          organization_id: string
          payment_plan_id?: string | null
          person_id: string
          previous?: Json | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          submitted_at?: string | null
          token: string
          updated_at?: string
        }
        Update: {
          answers?: Json | null
          cancelled_at?: string | null
          closed_at?: string | null
          consent_text?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          mode?: string
          organization_id?: string
          payment_plan_id?: string | null
          person_id?: string
          previous?: Json | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          submitted_at?: string | null
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "registration_forms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registration_forms_person_same_org"
            columns: ["person_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "registration_forms_plan_same_org"
            columns: ["payment_plan_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "payment_plans"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "registration_forms_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stage_statuses: {
        Row: {
          code: string
          color: string | null
          created_at: string
          id: string
          is_default: boolean
          is_done: boolean
          is_system: boolean
          label: string
          organization_id: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          color?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          is_done?: boolean
          is_system?: boolean
          label: string
          organization_id: string
          position?: number
          updated_at?: string
        }
        Update: {
          code?: string
          color?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          is_done?: boolean
          is_system?: boolean
          label?: string
          organization_id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stage_statuses_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          color: string | null
          created_at: string
          id: string
          name: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tags_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      visa_stages: {
        Row: {
          created_at: string
          description: string | null
          estimated_days: number | null
          id: string
          is_required: boolean
          name: string
          organization_id: string
          parent_id: string | null
          position: number
          updated_at: string
          visa_type_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          estimated_days?: number | null
          id?: string
          is_required?: boolean
          name: string
          organization_id: string
          parent_id?: string | null
          position?: number
          updated_at?: string
          visa_type_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          estimated_days?: number | null
          id?: string
          is_required?: boolean
          name?: string
          organization_id?: string
          parent_id?: string | null
          position?: number
          updated_at?: string
          visa_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visa_stages_parent_same_type"
            columns: ["parent_id", "visa_type_id"]
            isOneToOne: false
            referencedRelation: "visa_stages"
            referencedColumns: ["id", "visa_type_id"]
          },
          {
            foreignKeyName: "visa_stages_visa_same_org"
            columns: ["visa_type_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "visa_types"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "visa_stages_visa_type_id_fkey"
            columns: ["visa_type_id"]
            isOneToOne: false
            referencedRelation: "visa_types"
            referencedColumns: ["id"]
          },
        ]
      }
      visa_type_documents: {
        Row: {
          created_at: string
          deadline_days: number | null
          document_type_id: string
          id: string
          is_required: boolean
          organization_id: string
          position: number
          updated_at: string
          visa_type_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deadline_days?: number | null
          document_type_id: string
          id?: string
          is_required?: boolean
          organization_id: string
          position?: number
          updated_at?: string
          visa_type_id: string
        }
        Update: {
          created_at?: string
          deadline_days?: number | null
          document_type_id?: string
          id?: string
          is_required?: boolean
          organization_id?: string
          position?: number
          updated_at?: string
          visa_type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visa_type_documents_doc_same_org"
            columns: ["document_type_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "document_types"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "visa_type_documents_visa_same_org"
            columns: ["visa_type_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "visa_types"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      visa_types: {
        Row: {
          base_price: number | null
          contract_text: Json | null
          created_at: string
          currency: string
          description: string | null
          estimated_days: number | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          base_price?: number | null
          contract_text?: Json | null
          created_at?: string
          currency?: string
          description?: string | null
          estimated_days?: number | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          position?: number
          updated_at?: string
        }
        Update: {
          base_price?: number | null
          contract_text?: Json | null
          created_at?: string
          currency?: string
          description?: string | null
          estimated_days?: number | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "visa_types_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      abrir_ficha_de_cadastro: {
        Args: { p_token: string }
        Returns: {
          ddi: string
          email: string
          forma: Json
          modo: string
          nome: string
          organizacao: string
          situacao: string
          telefone: string
          tem_forma: boolean
        }[]
      }
      ajustar_data_do_ganho: {
        Args: { p_data: string; p_negocio: string }
        Returns: string
      }
      buscar_clientes: {
        Args: { p_busca?: string; p_deslocamento?: number; p_limite?: number }
        Returns: {
          client_since: string
          email: string
          full_name: string
          id: string
          owner_id: string
          parceiro_ddi: string
          parceiro_email: string
          parceiro_nome: string
          parceiro_telefone: string
          partner_organization_id: string
          phone: string
          phone_country_code: string
          total: number
        }[]
      }
      buscar_contatos_para_cliente: {
        Args: { p_busca?: string; p_limite?: number; p_organizacao: string }
        Returns: {
          email: string
          full_name: string
          id: string
          phone: string
          phone_country_code: string
          total: number
        }[]
      }
      buscar_encerradas: {
        Args: {
          p_busca?: string
          p_deslocamento?: number
          p_limite?: number
          p_situacao?: string
        }
        Returns: {
          closed_at: string
          full_name: string
          id: string
          person_id: string
          status: string
          title: string
          totais: Json
          total: number
        }[]
      }
      compactar_pagina: {
        Args: {
          p_ids: number[]
          p_page: string
          p_snapshot: string
          p_versao: number
        }
        Returns: number
      }
      confirmar_forma_de_pagamento_pela_equipe: {
        Args: { p_negocio: string; p_observacao?: string }
        Returns: undefined
      }
      contatos_parecidos: {
        Args: {
          p_ddi: string
          p_email: string
          p_ignorar?: string
          p_telefone: string
        }
        Returns: {
          bate_email: boolean
          bate_telefone: boolean
          full_name: string
          id: string
          lifecycle_stage: Database["public"]["Enums"]["person_lifecycle_stage"]
          na_lixeira: boolean
        }[]
      }
      criar_cliente: {
        Args: {
          p_confirmar_contato_parecido?: boolean
          p_contato?: string
          p_novo_contato?: Json
          p_organizacao: string
          p_parceiro?: string
        }
        Returns: Json
      }
      criar_cobranca: {
        Args: { p_cobranca: Json; p_parcelas: Json }
        Returns: string
      }
      criar_conversa: {
        Args: {
          p_client_folder: string
          p_project_id: string
          p_text: string
          p_title: string
        }
        Returns: string
      }
      criar_oportunidade: {
        Args: {
          p_confirmar_contato_parecido: boolean
          p_confirmar_outra_oportunidade: boolean
          p_contato?: string
          p_etapa: string
          p_novo_contato?: Json
          p_origem?: string
          p_titulo: string
        }
        Returns: Json
      }
      criar_processo: {
        Args: {
          p_item?: string
          p_opportunity?: string
          p_person: string
          p_title: string
          p_visa_type: string
        }
        Returns: string
      }
      editar_contrato: {
        Args: { p_corpo: Json; p_versao: string; p_versao_lida: string }
        Returns: string
      }
      enviar_ficha_de_cadastro: {
        Args: { p_consentimento: string; p_dados: Json; p_token: string }
        Returns: undefined
      }
      enviar_forma_de_pagamento: {
        Args: {
          p_negocio: string
          p_pedir_dados_de_novo?: boolean
          p_versao: string
        }
        Returns: string
      }
      ganhar_negocio: {
        Args: {
          p_cobrancas_sem_confirmacao?: boolean
          p_negocio: string
          p_simular?: boolean
        }
        Returns: Json
      }
      gerar_contrato: {
        Args: {
          p_corpo: Json
          p_negocio: string
          p_pessoa_versao: string
          p_resposta: string
        }
        Returns: string
      }
      marcar_como_cliente: {
        Args: { p_desde?: string; p_pessoa: string }
        Returns: undefined
      }
      reabrir_negocio: { Args: { p_negocio: string }; Returns: undefined }
      regerar_contrato: {
        Args: {
          p_corpo: Json
          p_pessoa_versao: string
          p_resposta: string
          p_versao: string
          p_versao_lida: string
        }
        Returns: string
      }
      reordenar_irmaos: {
        Args: { p_ids: string[]; p_tabela: string }
        Returns: undefined
      }
      reprogramar_cobranca: {
        Args: {
          p_amount: number
          p_id: string
          p_ocorrido_em: string
          p_parcelas: Json
        }
        Returns: undefined
      }
      responder_forma_de_pagamento: {
        Args: { p_aceita: boolean; p_motivo?: string; p_token: string }
        Returns: undefined
      }
      salvar_cadastro: {
        Args: { p_completo?: boolean; p_dados: Json; p_person: string }
        Returns: Json
      }
      salvar_forma_de_pagamento: {
        Args: { p_forma: Json; p_negocio: string }
        Returns: string
      }
      set_default_stage_status: { Args: { p_id: string }; Returns: undefined }
      swap_positions: {
        Args: { p_a: string; p_b: string; p_tabela: string }
        Returns: undefined
      }
      sync_manifesto: {
        Args: Record<PropertyKey, never>
        Returns: {
          linhas: number
          maximo_updated_at: string
          tabela: string
        }[]
      }
      ultimo_dia_para_assinar: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      voltar_forma_para_rascunho: {
        Args: { p_de?: string; p_negocio: string }
        Returns: undefined
      }
    }
    Enums: {
      member_role: "owner" | "admin" | "staff"
      opportunity_status: "open" | "won" | "lost"
      organization_type: "root" | "partner"
      person_lifecycle_stage: "contact" | "opportunity" | "client"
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
      member_role: ["owner", "admin", "staff"],
      opportunity_status: ["open", "won", "lost"],
      organization_type: ["root", "partner"],
      person_lifecycle_stage: ["contact", "opportunity", "client"],
    },
  },
} as const
