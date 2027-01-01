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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      advertising_campaign_recipients: {
        Row: {
          campaign_id: string
          clicked_at: string | null
          created_at: string
          id: string
          in_app_notification_id: string | null
          opened_at: string | null
          push_status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          clicked_at?: string | null
          created_at?: string
          id?: string
          in_app_notification_id?: string | null
          opened_at?: string | null
          push_status?: string
          user_id: string
        }
        Update: {
          campaign_id?: string
          clicked_at?: string | null
          created_at?: string
          id?: string
          in_app_notification_id?: string | null
          opened_at?: string | null
          push_status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "advertising_campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "advertising_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advertising_campaign_recipients_in_app_notification_id_fkey"
            columns: ["in_app_notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advertising_campaign_recipients_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      advertising_campaigns: {
        Row: {
          action_label: string | null
          action_url: string | null
          audience: string
          body: string
          created_at: string
          created_by: string
          id: string
          image_url: string | null
          paused_from_status: string | null
          scheduled_at: string | null
          send_push: boolean
          sent_at: string | null
          show_on_website: boolean
          started_at: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_label?: string | null
          action_url?: string | null
          audience?: string
          body: string
          created_at?: string
          created_by: string
          id?: string
          image_url?: string | null
          paused_from_status?: string | null
          scheduled_at?: string | null
          send_push?: boolean
          sent_at?: string | null
          show_on_website?: boolean
          started_at?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          action_label?: string | null
          action_url?: string | null
          audience?: string
          body?: string
          created_at?: string
          created_by?: string
          id?: string
          image_url?: string | null
          paused_from_status?: string | null
          scheduled_at?: string | null
          send_push?: boolean
          sent_at?: string | null
          show_on_website?: boolean
          started_at?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "advertising_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      advertising_push_attempts: {
        Row: {
          attempt_number: number
          attempted_at: string
          delivery_id: string
          error_code: string | null
          id: number
          outcome: string
          provider_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_number: number
          attempted_at?: string
          delivery_id: string
          error_code?: string | null
          id?: never
          outcome: string
          provider_message_id?: string | null
        }
        Update: {
          attempt_number?: number
          attempted_at?: string
          delivery_id?: string
          error_code?: string | null
          id?: never
          outcome?: string
          provider_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "advertising_push_attempts_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "advertising_push_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      advertising_push_deliveries: {
        Row: {
          attempts: number
          campaign_id: string
          created_at: string
          id: string
          last_error: string | null
          locked_at: string | null
          next_attempt_at: string
          provider_message_id: string | null
          sent_at: string | null
          status: string
          transport: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          campaign_id: string
          created_at?: string
          id?: string
          last_error?: string | null
          locked_at?: string | null
          next_attempt_at?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          transport: string
          user_id: string
        }
        Update: {
          attempts?: number
          campaign_id?: string
          created_at?: string
          id?: string
          last_error?: string | null
          locked_at?: string | null
          next_attempt_at?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          transport?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "advertising_push_deliveries_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "advertising_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advertising_push_deliveries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_user_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          entity_id: string | null
          entity_table: string
          id: number
          ip_region: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_table: string
          id?: never
          ip_region?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_table?: string
          id?: never
          ip_region?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          restaurant_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          restaurant_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          restaurant_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      company_expense_ledger: {
        Row: {
          amount_syp: number
          category: string
          correction_reason: string | null
          created_at: string
          created_by: string | null
          currency_code: string
          description: string
          event_type: string
          expense_date: string
          id: string
          original_expense_id: string | null
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount_syp: number
          category: string
          correction_reason?: string | null
          created_at?: string
          created_by?: string | null
          currency_code?: string
          description: string
          event_type: string
          expense_date: string
          id?: string
          original_expense_id?: string | null
          reference?: string | null
        }
        Update: {
          amount_syp?: number
          category?: string
          correction_reason?: string | null
          created_at?: string
          created_by?: string | null
          currency_code?: string
          description?: string
          event_type?: string
          expense_date?: string
          id?: string
          original_expense_id?: string | null
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_expense_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_expense_ledger_original_expense_id_fkey"
            columns: ["original_expense_id"]
            isOneToOne: false
            referencedRelation: "company_expense_ledger"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_addresses: {
        Row: {
          address_line: string
          apartment: string | null
          archived_at: string | null
          archived_by: string | null
          building: string | null
          created_at: string
          customer_id: string
          delivery_notes: string | null
          floor: string | null
          id: string
          is_active: boolean
          is_default: boolean
          label: string
          location: unknown
          recipient_name: string | null
          recipient_phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line: string
          apartment?: string | null
          archived_at?: string | null
          archived_by?: string | null
          building?: string | null
          created_at?: string
          customer_id: string
          delivery_notes?: string | null
          floor?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          label?: string
          location?: unknown
          recipient_name?: string | null
          recipient_phone?: string | null
          updated_at?: string
        }
        Update: {
          address_line?: string
          apartment?: string | null
          archived_at?: string | null
          archived_by?: string | null
          building?: string | null
          created_at?: string
          customer_id?: string
          delivery_notes?: string | null
          floor?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          label?: string
          location?: unknown
          recipient_name?: string | null
          recipient_phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_addresses_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          created_at: string
          default_address_id: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_address_id?: string | null
          id: string
        }
        Update: {
          created_at?: string
          default_address_id?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_default_address_fk"
            columns: ["default_address_id"]
            isOneToOne: false
            referencedRelation: "customer_addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_assignments: {
        Row: {
          assigned_at: string | null
          completed_at: string | null
          created_at: string
          dispatch_metadata: NonNullable<Json>
          dispatch_rank: number | null
          driver_id: string
          id: string
          offered_at: string
          order_id: string
          responded_at: string | null
          response_deadline: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          completed_at?: string | null
          created_at?: string
          dispatch_metadata?: NonNullable<Json>
          dispatch_rank?: number | null
          driver_id: string
          id?: string
          offered_at?: string
          order_id: string
          responded_at?: string | null
          response_deadline?: string | null
          status?: string
        }
        Update: {
          assigned_at?: string | null
          completed_at?: string | null
          created_at?: string
          dispatch_metadata?: NonNullable<Json>
          dispatch_rank?: number | null
          driver_id?: string
          id?: string
          offered_at?: string
          order_id?: string
          responded_at?: string | null
          response_deadline?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_assignments_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_assignments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_confirmations: {
        Row: {
          assignment_id: string
          attempts: number
          code_hash: string
          created_at: string
          delivery_accuracy_meters: number | null
          delivery_latitude: number | null
          delivery_longitude: number | null
          driver_id: string
          expires_at: string
          order_id: string
          proof_storage_path: string | null
          updated_at: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          attempts?: number
          code_hash: string
          created_at?: string
          delivery_accuracy_meters?: number | null
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          driver_id: string
          expires_at: string
          order_id: string
          proof_storage_path?: string | null
          updated_at?: string
          verified_at?: string | null
        }
        Update: {
          assignment_id?: string
          attempts?: number
          code_hash?: string
          created_at?: string
          delivery_accuracy_meters?: number | null
          delivery_latitude?: number | null
          delivery_longitude?: number | null
          driver_id?: string
          expires_at?: string
          order_id?: string
          proof_storage_path?: string | null
          updated_at?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delivery_confirmations_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: true
            referencedRelation: "delivery_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_confirmations_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_confirmations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_dispatches: {
        Row: {
          assigned_driver_id: string | null
          attempt_count: number
          attempted_driver_ids: string[]
          created_at: string
          dispatch_cycle: number
          last_attempt_at: string | null
          last_error: string | null
          next_attempt_at: string
          order_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_driver_id?: string | null
          attempt_count?: number
          attempted_driver_ids?: string[]
          created_at?: string
          dispatch_cycle?: number
          last_attempt_at?: string | null
          last_error?: string | null
          next_attempt_at?: string
          order_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          assigned_driver_id?: string | null
          attempt_count?: number
          attempted_driver_ids?: string[]
          created_at?: string
          dispatch_cycle?: number
          last_attempt_at?: string | null
          last_error?: string | null
          next_attempt_at?: string
          order_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_dispatches_assigned_driver_id_fkey"
            columns: ["assigned_driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_dispatches_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_experience_ratings: {
        Row: {
          comment: string | null
          created_at: string
          customer_id: string
          id: string
          order_id: string
          rating: number
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          customer_id: string
          id?: string
          order_id: string
          rating: number
        }
        Update: {
          comment?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          order_id?: string
          rating?: number
        }
        Relationships: [
          {
            foreignKeyName: "delivery_experience_ratings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_experience_ratings_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_milestone_events: {
        Row: {
          assignment_id: string
          created_at: string
          driver_id: string
          failure_reason: string | null
          id: string
          milestone: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          created_at?: string
          driver_id: string
          failure_reason?: string | null
          id?: string
          milestone: string
          order_id: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          driver_id?: string
          failure_reason?: string | null
          id?: string
          milestone?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_milestone_events_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "delivery_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_milestone_events_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_milestone_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_operations_events: {
        Row: {
          actor_user_id: string | null
          assignment_id: string | null
          created_at: string
          details: NonNullable<Json>
          driver_id: string | null
          event_type: string
          id: number
          order_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          assignment_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          driver_id?: string | null
          event_type: string
          id?: never
          order_id: string
          reason: string
        }
        Update: {
          actor_user_id?: string | null
          assignment_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          driver_id?: string | null
          event_type?: string
          id?: never
          order_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_operations_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_operations_events_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "delivery_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_operations_events_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_operations_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_route_quotes: {
        Row: {
          address_id: string
          consumed_at: string | null
          created_at: string
          customer_id: string
          delivery_fee_syp: number
          delivery_latitude: number
          delivery_longitude: number
          distance_meters: number
          duration_seconds: number
          expires_at: string
          id: string
          pickup_latitude: number
          pickup_longitude: number
          pricing_rule_id: string
          pricing_snapshot: NonNullable<Json>
          provider: string
          restaurant_id: string
          service_fee_syp: number
        }
        ComputedFields: never
        Insert: {
          address_id: string
          consumed_at?: string | null
          created_at?: string
          customer_id: string
          delivery_fee_syp: number
          delivery_latitude: number
          delivery_longitude: number
          distance_meters: number
          duration_seconds: number
          expires_at?: string
          id?: string
          pickup_latitude: number
          pickup_longitude: number
          pricing_rule_id: string
          pricing_snapshot: NonNullable<Json>
          provider: string
          restaurant_id: string
          service_fee_syp: number
        }
        Update: {
          address_id?: string
          consumed_at?: string | null
          created_at?: string
          customer_id?: string
          delivery_fee_syp?: number
          delivery_latitude?: number
          delivery_longitude?: number
          distance_meters?: number
          duration_seconds?: number
          expires_at?: string
          id?: string
          pickup_latitude?: number
          pickup_longitude?: number
          pricing_rule_id?: string
          pricing_snapshot?: NonNullable<Json>
          provider?: string
          restaurant_id?: string
          service_fee_syp?: number
        }
        Relationships: [
          {
            foreignKeyName: "delivery_route_quotes_address_id_fkey"
            columns: ["address_id"]
            isOneToOne: false
            referencedRelation: "customer_addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_route_quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_route_quotes_pricing_rule_id_fkey"
            columns: ["pricing_rule_id"]
            isOneToOne: false
            referencedRelation: "pricing_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_route_quotes_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_zones: {
        Row: {
          boundary: unknown
          city: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          boundary?: unknown
          city: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          boundary?: unknown
          city?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      device_push_tokens: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          last_registered_at: string
          platform: string
          push_token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          last_registered_at?: string
          platform: string
          push_token: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          last_registered_at?: string
          platform?: string
          push_token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_push_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      direct_delivery_details: {
        Row: {
          created_at: string
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          dropoff_contact_name: string | null
          dropoff_contact_phone: string | null
          item_description: string
          order_id: string
          pickup_contact_name: string | null
          pickup_contact_phone: string | null
          purchase_amount_syp: number | null
          purchase_approval_status: string
          purchase_required: boolean
          purchase_status: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_notes?: string | null
          customer_responded_at?: string | null
          driver_notes?: string | null
          dropoff_contact_name?: string | null
          dropoff_contact_phone?: string | null
          item_description: string
          order_id: string
          pickup_contact_name?: string | null
          pickup_contact_phone?: string | null
          purchase_amount_syp?: number | null
          purchase_approval_status?: string
          purchase_required?: boolean
          purchase_status?: string
          purchased_at?: string | null
          quoted_at?: string | null
          quoted_by_driver_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_notes?: string | null
          customer_responded_at?: string | null
          driver_notes?: string | null
          dropoff_contact_name?: string | null
          dropoff_contact_phone?: string | null
          item_description?: string
          order_id?: string
          pickup_contact_name?: string | null
          pickup_contact_phone?: string | null
          purchase_amount_syp?: number | null
          purchase_approval_status?: string
          purchase_required?: boolean
          purchase_status?: string
          purchased_at?: string | null
          quoted_at?: string | null
          quoted_by_driver_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "direct_delivery_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_delivery_details_quoted_by_driver_id_fkey"
            columns: ["quoted_by_driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      direct_delivery_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          details: NonNullable<Json>
          event_type: string
          id: number
          order_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type: string
          id?: never
          order_id: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type?: string
          id?: never
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "direct_delivery_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_delivery_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      direct_delivery_route_quotes: {
        Row: {
          consumed_at: string | null
          created_at: string
          customer_id: string
          delivery_fee_syp: number
          distance_meters: number
          dropoff_latitude: number
          dropoff_longitude: number
          duration_seconds: number
          expires_at: string
          id: string
          pickup_latitude: number
          pickup_longitude: number
          pricing_rule_id: string
          pricing_snapshot: NonNullable<Json>
          provider: string
          service_fee_syp: number
          zone_id: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          created_at?: string
          customer_id: string
          delivery_fee_syp: number
          distance_meters: number
          dropoff_latitude: number
          dropoff_longitude: number
          duration_seconds: number
          expires_at?: string
          id?: string
          pickup_latitude: number
          pickup_longitude: number
          pricing_rule_id: string
          pricing_snapshot: NonNullable<Json>
          provider: string
          service_fee_syp: number
          zone_id: string
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          customer_id?: string
          delivery_fee_syp?: number
          distance_meters?: number
          dropoff_latitude?: number
          dropoff_longitude?: number
          duration_seconds?: number
          expires_at?: string
          id?: string
          pickup_latitude?: number
          pickup_longitude?: number
          pricing_rule_id?: string
          pricing_snapshot?: NonNullable<Json>
          provider?: string
          service_fee_syp?: number
          zone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "direct_delivery_route_quotes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_delivery_route_quotes_pricing_rule_id_fkey"
            columns: ["pricing_rule_id"]
            isOneToOne: false
            referencedRelation: "pricing_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_delivery_route_quotes_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_applications: {
        Row: {
          governorate: string | null
          city: string
          created_at: string
          email: string | null
          experience_notes: string | null
          full_name: string
          id: string
          phone: string
          recovery_secret_hash: string | null
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          user_id: string
          vehicle_color: string | null
          vehicle_model: string | null
          vehicle_plate_number: string | null
          vehicle_type: string | null
        }
        ComputedFields: never
        Insert: {
          governorate?: string | null
          city: string
          created_at?: string
          email?: string | null
          experience_notes?: string | null
          full_name: string
          id?: string
          phone: string
          recovery_secret_hash?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id: string
          vehicle_color?: string | null
          vehicle_model?: string | null
          vehicle_plate_number?: string | null
          vehicle_type?: string | null
        }
        Update: {
          governorate?: string | null
          city?: string
          created_at?: string
          email?: string | null
          experience_notes?: string | null
          full_name?: string
          id?: string
          phone?: string
          recovery_secret_hash?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          vehicle_color?: string | null
          vehicle_model?: string | null
          vehicle_plate_number?: string | null
          vehicle_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      governorates: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name_ar: string
          name_en: string
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name_ar: string
          name_en: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name_ar?: string
          name_en?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      driver_daily_order_stats: {
        Row: {
          accepted_orders: number
          driver_id: string
          stat_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_orders?: number
          driver_id: string
          stat_date: string
          updated_at?: string
        }
        Update: {
          accepted_orders?: number
          driver_id?: string
          stat_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_daily_order_stats_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_documents: {
        Row: {
          created_at: string
          document_type: string
          driver_id: string
          expires_at: string | null
          id: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_type: string
          driver_id: string
          expires_at?: string | null
          id?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          storage_path: string
        }
        Update: {
          created_at?: string
          document_type?: string
          driver_id?: string
          expires_at?: string | null
          id?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_documents_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_documents_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_live_locations: {
        Row: {
          accuracy_meters: number | null
          assignment_id: string
          driver_id: string
          heading_degrees: number | null
          location: unknown
          order_id: string
          received_at: string
          recorded_at: string
          speed_mps: number | null
        }
        ComputedFields: never
        Insert: {
          accuracy_meters?: number | null
          assignment_id: string
          driver_id: string
          heading_degrees?: number | null
          location: unknown
          order_id: string
          received_at?: string
          recorded_at: string
          speed_mps?: number | null
        }
        Update: {
          accuracy_meters?: number | null
          assignment_id?: string
          driver_id?: string
          heading_degrees?: number | null
          location?: unknown
          order_id?: string
          received_at?: string
          recorded_at?: string
          speed_mps?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_live_locations_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: true
            referencedRelation: "delivery_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_live_locations_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_live_locations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_locations: {
        Row: {
          accuracy_meters: number | null
          driver_id: string
          heading_degrees: number | null
          id: number
          location: unknown
          received_at: string
          recorded_at: string
          speed_mps: number | null
        }
        ComputedFields: never
        Insert: {
          accuracy_meters?: number | null
          driver_id: string
          heading_degrees?: number | null
          id?: never
          location: unknown
          received_at?: string
          recorded_at?: string
          speed_mps?: number | null
        }
        Update: {
          accuracy_meters?: number | null
          driver_id?: string
          heading_degrees?: number | null
          id?: never
          location?: unknown
          received_at?: string
          recorded_at?: string
          speed_mps?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_locations_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_payout_requests: {
        Row: {
          amount_syp: number
          created_at: string
          driver_id: string
          driver_note: string | null
          financial_event_id: string | null
          id: string
          paid_at: string | null
          paid_by: string | null
          payout_details: string | null
          payout_method: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_syp: number
          created_at?: string
          driver_id: string
          driver_note?: string | null
          financial_event_id?: string | null
          id?: string
          paid_at?: string | null
          paid_by?: string | null
          payout_details?: string | null
          payout_method: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_syp?: number
          created_at?: string
          driver_id?: string
          driver_note?: string | null
          financial_event_id?: string | null
          id?: string
          paid_at?: string | null
          paid_by?: string | null
          payout_details?: string | null
          payout_method?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_payout_requests_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_payout_requests_paid_by_fkey"
            columns: ["paid_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_payout_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_profile_change_requests: {
        Row: {
          created_at: string
          driver_id: string | null
          id: string
          rejection_reason: string | null
          requested_changes: NonNullable<Json>
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          driver_id?: string | null
          id?: string
          rejection_reason?: string | null
          requested_changes: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          driver_id?: string | null
          id?: string
          rejection_reason?: string | null
          requested_changes?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_profile_change_requests_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_ratings: {
        Row: {
          comment: string | null
          created_at: string
          customer_id: string
          driver_id: string
          id: string
          order_id: string
          rating: number
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          customer_id: string
          driver_id: string
          id?: string
          order_id: string
          rating: number
        }
        Update: {
          comment?: string | null
          created_at?: string
          customer_id?: string
          driver_id?: string
          id?: string
          order_id?: string
          rating?: number
        }
        Relationships: [
          {
            foreignKeyName: "driver_ratings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_ratings_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_ratings_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_recovery_attempts: {
        Row: {
          failed_attempts: number
          locked_until: string | null
          phone: string
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          failed_attempts?: number
          locked_until?: string | null
          phone: string
          window_started_at?: string
        }
        Update: {
          failed_attempts?: number
          locked_until?: string | null
          phone?: string
          window_started_at?: string
        }
        Relationships: []
      }
      driver_settlements: {
        Row: {
          amount_minor: number
          created_at: string
          created_by: string | null
          driver_id: string
          id: string
          paid_at: string | null
          period_end: string
          period_start: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          created_by?: string | null
          driver_id: string
          id?: string
          paid_at?: string | null
          period_end: string
          period_start: string
          status?: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          created_by?: string | null
          driver_id?: string
          id?: string
          paid_at?: string | null
          period_end?: string
          period_start?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "driver_settlements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_settlements_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_status_history: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          driver_id: string
          id: number
          metadata: NonNullable<Json>
          new_status: string | null
          previous_status: string | null
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          driver_id: string
          id?: never
          metadata?: NonNullable<Json>
          new_status?: string | null
          previous_status?: string | null
          reason?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          driver_id?: string
          id?: never
          metadata?: NonNullable<Json>
          new_status?: string | null
          previous_status?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_status_history_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_status_history_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_whatsapp_otp_sessions: {
        Row: {
          attempts: number
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          phone: string
          provider_request_id: string
          purpose: string
          request_ip: string | null
          status: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          phone: string
          provider_request_id: string
          purpose: string
          request_ip?: string | null
          status?: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          phone?: string
          provider_request_id?: string
          purpose?: string
          request_ip?: string | null
          status?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      drivers: {
        Row: {
          application_id: string | null
          approval_status: string
          approved_at: string | null
          approved_by: string | null
          availability_status: string
          created_at: string
          employment_status: string
          id: string
          service_zone_id: string | null
          suspension_reason: string | null
          terminated_at: string | null
          terminated_by: string | null
          termination_reason: string | null
          updated_at: string
          user_id: string
          vehicle_id: string | null
        }
        ComputedFields: never
        Insert: {
          application_id?: string | null
          approval_status?: string
          approved_at?: string | null
          approved_by?: string | null
          availability_status?: string
          created_at?: string
          employment_status?: string
          id?: string
          service_zone_id?: string | null
          suspension_reason?: string | null
          terminated_at?: string | null
          terminated_by?: string | null
          termination_reason?: string | null
          updated_at?: string
          user_id: string
          vehicle_id?: string | null
        }
        Update: {
          application_id?: string | null
          approval_status?: string
          approved_at?: string | null
          approved_by?: string | null
          availability_status?: string
          created_at?: string
          employment_status?: string
          id?: string
          service_zone_id?: string | null
          suspension_reason?: string | null
          terminated_at?: string | null
          terminated_by?: string | null
          termination_reason?: string | null
          updated_at?: string
          user_id?: string
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "drivers_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "driver_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drivers_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drivers_service_zone_fk"
            columns: ["service_zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drivers_terminated_by_fkey"
            columns: ["terminated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drivers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "drivers_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_account_entries: {
        Row: {
          account_code: string
          amount_syp: number
          balance_delta_syp: number
          created_at: string
          created_by: string | null
          currency_code: string
          driver_id: string | null
          entity_type: string
          entry_type: string
          event_id: string
          id: number
          note: string
          order_id: string | null
          reference: string | null
          restaurant_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_code: string
          amount_syp: number
          balance_delta_syp: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          driver_id?: string | null
          entity_type: string
          entry_type: string
          event_id?: string
          id?: never
          note: string
          order_id?: string | null
          reference?: string | null
          restaurant_id?: string | null
        }
        Update: {
          account_code?: string
          amount_syp?: number
          balance_delta_syp?: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          driver_id?: string | null
          entity_type?: string
          entry_type?: string
          event_id?: string
          id?: never
          note?: string
          order_id?: string | null
          reference?: string | null
          restaurant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_account_entries_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_account_entries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_account_entries_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_order_postings: {
        Row: {
          cash_collected_at_posting_syp: number
          created_at: string
          created_by: string | null
          currency_code: string
          driver_earning_syp: number
          driver_id: string | null
          fulfillment_type: string
          gross_sales_syp: number
          note: string | null
          order_channel: string
          order_id: string
          order_total_syp: number
          payment_method: string
          restaurant_commission_due_syp: number
          restaurant_commission_syp: number
          restaurant_id: string | null
          restaurant_net_payable_syp: number
        }
        ComputedFields: never
        Insert: {
          cash_collected_at_posting_syp?: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          driver_earning_syp?: number
          driver_id?: string | null
          fulfillment_type: string
          gross_sales_syp?: number
          note?: string | null
          order_channel: string
          order_id: string
          order_total_syp: number
          payment_method: string
          restaurant_commission_due_syp?: number
          restaurant_commission_syp?: number
          restaurant_id?: string | null
          restaurant_net_payable_syp?: number
        }
        Update: {
          cash_collected_at_posting_syp?: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          driver_earning_syp?: number
          driver_id?: string | null
          fulfillment_type?: string
          gross_sales_syp?: number
          note?: string | null
          order_channel?: string
          order_id?: string
          order_total_syp?: number
          payment_method?: string
          restaurant_commission_due_syp?: number
          restaurant_commission_syp?: number
          restaurant_id?: string | null
          restaurant_net_payable_syp?: number
        }
        Relationships: [
          {
            foreignKeyName: "financial_order_postings_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_order_postings_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_order_postings_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_transactions: {
        Row: {
          amount_minor: number
          created_at: string
          created_by: string | null
          currency_code: string
          description: string | null
          direction: string
          driver_id: string | null
          id: string
          order_id: string | null
          reference: string | null
          restaurant_id: string | null
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          amount_minor: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          description?: string | null
          direction: string
          driver_id?: string | null
          id?: string
          order_id?: string | null
          reference?: string | null
          restaurant_id?: string | null
          transaction_type: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          description?: string | null
          direction?: string
          driver_id?: string | null
          id?: string
          order_id?: string | null
          reference?: string | null
          restaurant_id?: string | null
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_channel_settings: {
        Row: {
          channel: string
          integration_status: string
          is_enabled: boolean
          last_verified_at: string | null
          provider: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          integration_status?: string
          is_enabled?: boolean
          last_verified_at?: string | null
          provider: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          channel?: string
          integration_status?: string
          is_enabled?: boolean
          last_verified_at?: string | null
          provider?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_channel_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_delivery_attempts: {
        Row: {
          attempt_number: number
          attempted_at: string
          error_code: string | null
          id: number
          notification_id: string
          outcome: string
          provider: string | null
          provider_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_number: number
          attempted_at?: string
          error_code?: string | null
          id?: never
          notification_id: string
          outcome: string
          provider?: string | null
          provider_message_id?: string | null
        }
        Update: {
          attempt_number?: number
          attempted_at?: string
          error_code?: string | null
          id?: never
          notification_id?: string
          outcome?: string
          provider?: string | null
          provider_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_delivery_attempts_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_templates: {
        Row: {
          body_template: string
          channel: string
          event_key: string
          id: string
          is_enabled: boolean
          title_template: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body_template: string
          channel: string
          event_key: string
          id?: string
          is_enabled?: boolean
          title_template: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body_template?: string
          channel?: string
          event_key?: string
          id?: string
          is_enabled?: boolean
          title_template?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_test_push_tokens: {
        Row: {
          admin_user_id: string
          platform: string
          push_token: string
          registered_at: string
        }
        ComputedFields: never
        Insert: {
          admin_user_id: string
          platform: string
          push_token: string
          registered_at?: string
        }
        Update: {
          admin_user_id?: string
          platform?: string
          push_token?: string
          registered_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_test_push_tokens_admin_user_id_fkey"
            columns: ["admin_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          attempts: number
          body: string
          channel: string
          created_at: string
          data: NonNullable<Json>
          delivery_status: string
          event_key: string | null
          failed_at: string | null
          id: string
          last_error: string | null
          locked_at: string | null
          next_attempt_at: string | null
          provider: string | null
          provider_message_id: string | null
          read_at: string | null
          sent_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body: string
          channel: string
          created_at?: string
          data?: NonNullable<Json>
          delivery_status?: string
          event_key?: string | null
          failed_at?: string | null
          id?: string
          last_error?: string | null
          locked_at?: string | null
          next_attempt_at?: string | null
          provider?: string | null
          provider_message_id?: string | null
          read_at?: string | null
          sent_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          attempts?: number
          body?: string
          channel?: string
          created_at?: string
          data?: NonNullable<Json>
          delivery_status?: string
          event_key?: string | null
          failed_at?: string | null
          id?: string
          last_error?: string | null
          locked_at?: string | null
          next_attempt_at?: string | null
          provider?: string | null
          provider_message_id?: string | null
          read_at?: string | null
          sent_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          line_total_minor: number
          order_id: string
          product_id: string | null
          product_name_snapshot: string
          quantity: number
          selected_options: NonNullable<Json>
          unit_price_minor: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          line_total_minor: number
          order_id: string
          product_id?: string | null
          product_name_snapshot: string
          quantity: number
          selected_options?: NonNullable<Json>
          unit_price_minor: number
        }
        Update: {
          created_at?: string
          id?: string
          line_total_minor?: number
          order_id?: string
          product_id?: string | null
          product_name_snapshot?: string
          quantity?: number
          selected_options?: NonNullable<Json>
          unit_price_minor?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      order_note_history: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          note_text: string
          note_type: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: never
          note_text: string
          note_type: string
          order_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: never
          note_text?: string
          note_type?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_note_history_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_note_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_payment_transactions: {
        Row: {
          amount_syp: number
          collected_by_type: string
          collected_by_user_id: string | null
          created_at: string
          created_by: string | null
          currency_code: string
          driver_id: string | null
          id: string
          idempotency_key: string
          note: string | null
          order_id: string
          payment_method: string
          provider_code: string | null
          provider_transaction_id: string | null
          reference: string | null
          source_financial_entry_id: number | null
          status: string
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          amount_syp: number
          collected_by_type: string
          collected_by_user_id?: string | null
          created_at?: string
          created_by?: string | null
          currency_code?: string
          driver_id?: string | null
          id?: string
          idempotency_key?: string
          note?: string | null
          order_id: string
          payment_method: string
          provider_code?: string | null
          provider_transaction_id?: string | null
          reference?: string | null
          source_financial_entry_id?: number | null
          status: string
          transaction_type: string
        }
        Update: {
          amount_syp?: number
          collected_by_type?: string
          collected_by_user_id?: string | null
          created_at?: string
          created_by?: string | null
          currency_code?: string
          driver_id?: string | null
          id?: string
          idempotency_key?: string
          note?: string | null
          order_id?: string
          payment_method?: string
          provider_code?: string | null
          provider_transaction_id?: string | null
          reference?: string | null
          source_financial_entry_id?: number | null
          status?: string
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_payment_transactions_collected_by_user_id_fkey"
            columns: ["collected_by_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_payment_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_payment_transactions_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_payment_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_payment_transactions_provider_code_fkey"
            columns: ["provider_code"]
            isOneToOne: false
            referencedRelation: "payment_provider_registry"
            referencedColumns: ["provider_code"]
          },
          {
            foreignKeyName: "order_payment_transactions_source_financial_entry_id_fkey"
            columns: ["source_financial_entry_id"]
            isOneToOne: true
            referencedRelation: "financial_account_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      order_status_history: {
        Row: {
          changed_by: string | null
          created_at: string
          id: number
          new_status: string
          note: string | null
          old_status: string | null
          order_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          id?: never
          new_status: string
          note?: string | null
          old_status?: string | null
          order_id: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          id?: never
          new_status?: string
          note?: string | null
          old_status?: string | null
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_status_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          address_id: string | null
          area_fee_minor: number
          cancelled_at: string | null
          confirmed_at: string | null
          created_at: string
          currency_code: string
          customer_id: string
          customer_notes: string | null
          delivered_at: string | null
          delivery_address_snapshot: NonNullable<Json>
          delivery_distance_meters: number | null
          delivery_duration_seconds: number | null
          delivery_fee_minor: number
          delivery_location: unknown
          delivery_pricing_rule_id: string | null
          delivery_pricing_snapshot: NonNullable<Json>
          delivery_route_provider: string | null
          delivery_route_quote_id: string | null
          discount_minor: number
          driver_notes: string | null
          driver_payout_minor: number
          fulfillment_type: string
          general_order_notes: string | null
          id: string
          order_channel: string
          order_number: number
          payment_method: string
          payment_status: string
          pickup_address_snapshot: Json | null
          pickup_location: unknown
          placed_at: string
          ready_at: string | null
          restaurant_commission_minor: number
          restaurant_id: string | null
          restaurant_notes: string | null
          service_fee_minor: number
          status: string
          subtotal_minor: number
          total_minor: number
          updated_at: string
          whatsapp_opened_at: string | null
          whatsapp_response_at: string | null
          whatsapp_status: string | null
        }
        ComputedFields: never
        Insert: {
          address_id?: string | null
          area_fee_minor?: number
          cancelled_at?: string | null
          confirmed_at?: string | null
          created_at?: string
          currency_code?: string
          customer_id: string
          customer_notes?: string | null
          delivered_at?: string | null
          delivery_address_snapshot: NonNullable<Json>
          delivery_distance_meters?: number | null
          delivery_duration_seconds?: number | null
          delivery_fee_minor?: number
          delivery_location?: unknown
          delivery_pricing_rule_id?: string | null
          delivery_pricing_snapshot?: NonNullable<Json>
          delivery_route_provider?: string | null
          delivery_route_quote_id?: string | null
          discount_minor?: number
          driver_notes?: string | null
          driver_payout_minor?: number
          fulfillment_type?: string
          general_order_notes?: string | null
          id?: string
          order_channel?: string
          order_number?: never
          payment_method?: string
          payment_status?: string
          pickup_address_snapshot?: Json | null
          pickup_location?: unknown
          placed_at?: string
          ready_at?: string | null
          restaurant_commission_minor?: number
          restaurant_id?: string | null
          restaurant_notes?: string | null
          service_fee_minor?: number
          status?: string
          subtotal_minor: number
          total_minor: number
          updated_at?: string
          whatsapp_opened_at?: string | null
          whatsapp_response_at?: string | null
          whatsapp_status?: string | null
        }
        Update: {
          address_id?: string | null
          area_fee_minor?: number
          cancelled_at?: string | null
          confirmed_at?: string | null
          created_at?: string
          currency_code?: string
          customer_id?: string
          customer_notes?: string | null
          delivered_at?: string | null
          delivery_address_snapshot?: NonNullable<Json>
          delivery_distance_meters?: number | null
          delivery_duration_seconds?: number | null
          delivery_fee_minor?: number
          delivery_location?: unknown
          delivery_pricing_rule_id?: string | null
          delivery_pricing_snapshot?: NonNullable<Json>
          delivery_route_provider?: string | null
          delivery_route_quote_id?: string | null
          discount_minor?: number
          driver_notes?: string | null
          driver_payout_minor?: number
          fulfillment_type?: string
          general_order_notes?: string | null
          id?: string
          order_channel?: string
          order_number?: never
          payment_method?: string
          payment_status?: string
          pickup_address_snapshot?: Json | null
          pickup_location?: unknown
          placed_at?: string
          ready_at?: string | null
          restaurant_commission_minor?: number
          restaurant_id?: string | null
          restaurant_notes?: string | null
          service_fee_minor?: number
          status?: string
          subtotal_minor?: number
          total_minor?: number
          updated_at?: string
          whatsapp_opened_at?: string | null
          whatsapp_response_at?: string | null
          whatsapp_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_address_id_fkey"
            columns: ["address_id"]
            isOneToOne: false
            referencedRelation: "customer_addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_delivery_pricing_rule_id_fkey"
            columns: ["delivery_pricing_rule_id"]
            isOneToOne: false
            referencedRelation: "pricing_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_delivery_route_quote_fk"
            columns: ["delivery_route_quote_id"]
            isOneToOne: false
            referencedRelation: "delivery_route_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_provider_registry: {
        Row: {
          created_at: string
          display_name: string
          integration_status: string
          is_enabled: boolean
          operating_country: string
          provider_code: string
          public_metadata: NonNullable<Json>
          settlement_currency: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          integration_status?: string
          is_enabled?: boolean
          operating_country: string
          provider_code: string
          public_metadata?: NonNullable<Json>
          settlement_currency?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          integration_status?: string
          is_enabled?: boolean
          operating_country?: string
          provider_code?: string
          public_metadata?: NonNullable<Json>
          settlement_currency?: string
          updated_at?: string
        }
        Relationships: []
      }
      phone_order_details: {
        Row: {
          approval_status: string
          contact_mode: string
          created_at: string
          customer_approved_amount_syp: number | null
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          expected_restaurant_amount_syp: number
          order_id: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          quoted_restaurant_amount_syp: number | null
          request_description: string
          restaurant_availability: string
          restaurant_phone_snapshot: string | null
          updated_at: string
          workflow_status: string
        }
        ComputedFields: never
        Insert: {
          approval_status?: string
          contact_mode: string
          created_at?: string
          customer_approved_amount_syp?: number | null
          customer_notes?: string | null
          customer_responded_at?: string | null
          driver_notes?: string | null
          expected_restaurant_amount_syp?: number
          order_id: string
          purchased_at?: string | null
          quoted_at?: string | null
          quoted_by_driver_id?: string | null
          quoted_restaurant_amount_syp?: number | null
          request_description: string
          restaurant_availability?: string
          restaurant_phone_snapshot?: string | null
          updated_at?: string
          workflow_status?: string
        }
        Update: {
          approval_status?: string
          contact_mode?: string
          created_at?: string
          customer_approved_amount_syp?: number | null
          customer_notes?: string | null
          customer_responded_at?: string | null
          driver_notes?: string | null
          expected_restaurant_amount_syp?: number
          order_id?: string
          purchased_at?: string | null
          quoted_at?: string | null
          quoted_by_driver_id?: string | null
          quoted_restaurant_amount_syp?: number | null
          request_description?: string
          restaurant_availability?: string
          restaurant_phone_snapshot?: string | null
          updated_at?: string
          workflow_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_order_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "phone_order_details_quoted_by_driver_id_fkey"
            columns: ["quoted_by_driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_order_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          details: NonNullable<Json>
          event_type: string
          id: number
          order_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type: string
          id?: never
          order_id: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type?: string
          id?: never
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_order_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "phone_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_analytics_settings: {
        Row: {
          retention_days: number
          singleton: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          retention_days?: number
          singleton?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          retention_days?: number
          singleton?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_analytics_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_qr_codes: {
        Row: {
          created_at: string
          public_code: string
          singleton: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          public_code?: string
          singleton?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          public_code?: string
          singleton?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      platform_qr_scan_events: {
        Row: {
          browser_family: string
          campaign: string | null
          device_type: string
          id: number
          qr_singleton: boolean
          scanned_at: string
          session_key: string | null
          source: string | null
          visitor_key: string | null
        }
        ComputedFields: never
        Insert: {
          browser_family?: string
          campaign?: string | null
          device_type?: string
          id?: never
          qr_singleton?: boolean
          scanned_at?: string
          session_key?: string | null
          source?: string | null
          visitor_key?: string | null
        }
        Update: {
          browser_family?: string
          campaign?: string | null
          device_type?: string
          id?: never
          qr_singleton?: boolean
          scanned_at?: string
          session_key?: string | null
          source?: string | null
          visitor_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_qr_scan_events_qr_singleton_fkey"
            columns: ["qr_singleton"]
            isOneToOne: false
            referencedRelation: "platform_qr_codes"
            referencedColumns: ["singleton"]
          },
        ]
      }
      platform_revenue_settings: {
        Row: {
          default_restaurant_commission_basis_points: number
          promotions_enabled: boolean
          restaurant_subscriptions_enabled: boolean
          singleton: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          default_restaurant_commission_basis_points?: number
          promotions_enabled?: boolean
          restaurant_subscriptions_enabled?: boolean
          singleton?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          default_restaurant_commission_basis_points?: number
          promotions_enabled?: boolean
          restaurant_subscriptions_enabled?: boolean
          singleton?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_revenue_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_revenue_settings_audit: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: number
          new_settings: NonNullable<Json>
          old_settings: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_settings: NonNullable<Json>
          old_settings: NonNullable<Json>
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_settings?: NonNullable<Json>
          old_settings?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "platform_revenue_settings_audit_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pricing_rules: {
        Row: {
          area_fee_minor: number
          base_fee_minor: number
          created_at: string
          id: string
          is_active: boolean
          minimum_fee_minor: number
          name: string
          per_km_fee_minor: number
          service_fee_minor: number
          updated_at: string
          valid_from: string | null
          valid_until: string | null
          zone_id: string | null
        }
        ComputedFields: never
        Insert: {
          area_fee_minor?: number
          base_fee_minor?: number
          created_at?: string
          id?: string
          is_active?: boolean
          minimum_fee_minor?: number
          name: string
          per_km_fee_minor?: number
          service_fee_minor?: number
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
          zone_id?: string | null
        }
        Update: {
          area_fee_minor?: number
          base_fee_minor?: number
          created_at?: string
          id?: string
          is_active?: boolean
          minimum_fee_minor?: number
          name?: string
          per_km_fee_minor?: number
          service_fee_minor?: number
          updated_at?: string
          valid_from?: string | null
          valid_until?: string | null
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pricing_rules_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      product_option_values: {
        Row: {
          created_at: string
          id: string
          is_available: boolean
          name: string
          option_id: string
          price_delta_minor: number
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_available?: boolean
          name: string
          option_id: string
          price_delta_minor?: number
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          is_available?: boolean
          name?: string
          option_id?: string
          price_delta_minor?: number
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_option_values_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "product_options"
            referencedColumns: ["id"]
          },
        ]
      }
      product_options: {
        Row: {
          created_at: string
          id: string
          is_required: boolean
          max_selections: number
          min_selections: number
          name: string
          option_type: string
          product_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_required?: boolean
          max_selections?: number
          min_selections?: number
          name: string
          option_type?: string
          product_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          is_required?: boolean
          max_selections?: number
          min_selections?: number
          name?: string
          option_type?: string
          product_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_options_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category_id: string | null
          created_at: string
          description: string | null
          id: string
          image_path: string | null
          is_available: boolean
          name: string
          price_minor: number
          restaurant_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_path?: string | null
          is_available?: boolean
          name: string
          price_minor: number
          restaurant_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_path?: string | null
          is_available?: boolean
          name?: string
          price_minor?: number
          restaurant_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string
          id: string
          is_active: boolean
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id: string
          is_active?: boolean
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          is_active?: boolean
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      qr_scan_events: {
        Row: {
          coarse_region: string | null
          id: number
          qr_code_id: string
          scanned_at: string
          source: string | null
        }
        ComputedFields: never
        Insert: {
          coarse_region?: string | null
          id?: never
          qr_code_id: string
          scanned_at?: string
          source?: string | null
        }
        Update: {
          coarse_region?: string | null
          id?: never
          qr_code_id?: string
          scanned_at?: string
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "qr_scan_events_qr_code_id_fkey"
            columns: ["qr_code_id"]
            isOneToOne: false
            referencedRelation: "restaurant_qr_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_commission_audit: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: number
          new_commission_basis_points: number
          new_is_custom: boolean
          old_commission_basis_points: number
          old_is_custom: boolean
          restaurant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_commission_basis_points: number
          new_is_custom: boolean
          old_commission_basis_points: number
          old_is_custom: boolean
          restaurant_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_commission_basis_points?: number
          new_is_custom?: boolean
          old_commission_basis_points?: number
          old_is_custom?: boolean
          restaurant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_commission_audit_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_commission_audit_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_hours: {
        Row: {
          closes_at: string | null
          id: string
          is_closed: boolean
          opens_at: string | null
          restaurant_id: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          closes_at?: string | null
          id?: string
          is_closed?: boolean
          opens_at?: string | null
          restaurant_id: string
          weekday: number
        }
        Update: {
          closes_at?: string | null
          id?: string
          is_closed?: boolean
          opens_at?: string | null
          restaurant_id?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_hours_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_management_private: {
        Row: {
          management_notes: string | null
          restaurant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          management_notes?: string | null
          restaurant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          management_notes?: string | null
          restaurant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_management_private_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: true
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_management_private_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_qr_analytics_events: {
        Row: {
          browser_family: string
          campaign: string | null
          device_type: string
          id: number
          qr_code_id: string
          scan_event_id: number
          scanned_at: string
          session_key: string
          visitor_key: string
        }
        ComputedFields: never
        Insert: {
          browser_family?: string
          campaign?: string | null
          device_type?: string
          id?: never
          qr_code_id: string
          scan_event_id: number
          scanned_at?: string
          session_key: string
          visitor_key: string
        }
        Update: {
          browser_family?: string
          campaign?: string | null
          device_type?: string
          id?: never
          qr_code_id?: string
          scan_event_id?: number
          scanned_at?: string
          session_key?: string
          visitor_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_qr_analytics_events_qr_code_id_fkey"
            columns: ["qr_code_id"]
            isOneToOne: false
            referencedRelation: "restaurant_qr_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_qr_analytics_events_scan_event_id_fkey"
            columns: ["scan_event_id"]
            isOneToOne: true
            referencedRelation: "qr_scan_events"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_qr_codes: {
        Row: {
          created_at: string
          id: string
          public_code: string
          restaurant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          public_code?: string
          restaurant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          public_code?: string
          restaurant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_qr_codes_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: true
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_ratings: {
        Row: {
          comment: string | null
          created_at: string
          customer_id: string
          id: string
          order_id: string
          rating: number
          restaurant_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          customer_id: string
          id?: string
          order_id: string
          rating: number
          restaurant_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          customer_id?: string
          id?: string
          order_id?: string
          rating?: number
          restaurant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_ratings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_ratings_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_ratings_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_settlements: {
        Row: {
          adjustments_minor: number
          commission_minor: number
          created_at: string
          created_by: string | null
          gross_sales_minor: number
          id: string
          net_payable_minor: number
          paid_at: string | null
          period_end: string
          period_start: string
          restaurant_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          adjustments_minor?: number
          commission_minor?: number
          created_at?: string
          created_by?: string | null
          gross_sales_minor?: number
          id?: string
          net_payable_minor: number
          paid_at?: string | null
          period_end: string
          period_start: string
          restaurant_id: string
          status?: string
        }
        Update: {
          adjustments_minor?: number
          commission_minor?: number
          created_at?: string
          created_by?: string | null
          gross_sales_minor?: number
          id?: string
          net_payable_minor?: number
          paid_at?: string | null
          period_end?: string
          period_start?: string
          restaurant_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_settlements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_settlements_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_users: {
        Row: {
          access_level: string
          created_at: string
          restaurant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_level?: string
          created_at?: string
          restaurant_id: string
          user_id: string
        }
        Update: {
          access_level?: string
          created_at?: string
          restaurant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_users_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "restaurant_users_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurants: {
        Row: {
          address_line: string
          city: string
          commission_basis_points: number
          commission_is_custom: boolean
          cover_path: string | null
          created_at: string
          description: string | null
          estimated_prep_minutes: number
          id: string
          location: unknown
          logo_path: string | null
          minimum_order_minor: number
          name: string
          online_orders_enabled: boolean
          phone: string | null
          phone_orders_enabled: boolean
          restaurant_portal_enabled: boolean
          slug: string
          status: string
          updated_at: string
          whatsapp_orders_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          address_line: string
          city: string
          commission_basis_points?: number
          commission_is_custom?: boolean
          cover_path?: string | null
          created_at?: string
          description?: string | null
          estimated_prep_minutes?: number
          id?: string
          location?: unknown
          logo_path?: string | null
          minimum_order_minor?: number
          name: string
          online_orders_enabled?: boolean
          phone?: string | null
          phone_orders_enabled?: boolean
          restaurant_portal_enabled?: boolean
          slug: string
          status?: string
          updated_at?: string
          whatsapp_orders_enabled?: boolean
        }
        Update: {
          address_line?: string
          city?: string
          commission_basis_points?: number
          commission_is_custom?: boolean
          cover_path?: string | null
          created_at?: string
          description?: string | null
          estimated_prep_minutes?: number
          id?: string
          location?: unknown
          logo_path?: string | null
          minimum_order_minor?: number
          name?: string
          online_orders_enabled?: boolean
          phone?: string | null
          phone_orders_enabled?: boolean
          restaurant_portal_enabled?: boolean
          slug?: string
          status?: string
          updated_at?: string
          whatsapp_orders_enabled?: boolean
        }
        Relationships: []
      }
      roles: {
        Row: {
          code: string
          display_name: string
          id: number
        }
        ComputedFields: never
        Insert: {
          code: string
          display_name: string
          id?: never
        }
        Update: {
          code?: string
          display_name?: string
          id?: never
        }
        Relationships: []
      }
      support_ticket_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          event_type: string
          id: number
          is_internal: boolean
          message: string | null
          new_assignee: string | null
          new_status: string | null
          old_assignee: string | null
          old_status: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          event_type: string
          id?: never
          is_internal?: boolean
          message?: string | null
          new_assignee?: string | null
          new_status?: string | null
          old_assignee?: string | null
          old_status?: string | null
          ticket_id: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          event_type?: string
          id?: never
          is_internal?: boolean
          message?: string | null
          new_assignee?: string | null
          new_status?: string | null
          old_assignee?: string | null
          old_status?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_events_new_assignee_fkey"
            columns: ["new_assignee"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_events_old_assignee_fkey"
            columns: ["old_assignee"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_events_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assigned_to: string | null
          category: string
          closed_at: string | null
          created_at: string
          description: string
          driver_id: string | null
          id: string
          opened_by: string
          order_id: string | null
          priority: string
          resolution_summary: string | null
          resolved_at: string | null
          restaurant_id: string | null
          status: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          category?: string
          closed_at?: string | null
          created_at?: string
          description: string
          driver_id?: string | null
          id?: string
          opened_by: string
          order_id?: string | null
          priority?: string
          resolution_summary?: string | null
          resolved_at?: string | null
          restaurant_id?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          category?: string
          closed_at?: string | null
          created_at?: string
          description?: string
          driver_id?: string | null
          id?: string
          opened_by?: string
          order_id?: string | null
          priority?: string
          resolution_summary?: string | null
          resolved_at?: string | null
          restaurant_id?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "drivers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      system_setting_audit: {
        Row: {
          change_source: string
          changed_at: string
          changed_by: string | null
          id: number
          new_enabled: boolean
          old_enabled: boolean
          setting_key: string
        }
        ComputedFields: never
        Insert: {
          change_source?: string
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_enabled: boolean
          old_enabled: boolean
          setting_key: string
        }
        Update: {
          change_source?: string
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_enabled?: boolean
          old_enabled?: boolean
          setting_key?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          enabled: boolean
          setting_key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled: boolean
          setting_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          setting_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      user_notification_preferences: {
        Row: {
          channel: string
          enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          channel?: string
          enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          assigned_by: string | null
          created_at: string
          role_id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          created_at?: string
          role_id: number
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          role_id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicles: {
        Row: {
          capacity: number | null
          color: string | null
          created_at: string
          id: string
          is_active: boolean
          make: string | null
          model: string | null
          owner_user_id: string
          plate_number: string | null
          updated_at: string
          vehicle_type: string
        }
        ComputedFields: never
        Insert: {
          capacity?: number | null
          color?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          make?: string | null
          model?: string | null
          owner_user_id: string
          plate_number?: string | null
          updated_at?: string
          vehicle_type: string
        }
        Update: {
          capacity?: number | null
          color?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          make?: string | null
          model?: string | null
          owner_user_id?: string
          plate_number?: string | null
          updated_at?: string
          vehicle_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicles_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      web_push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          endpoint: string
          expiration_time: string | null
          id: string
          is_active: boolean
          last_registered_at: string
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_key: string
          created_at?: string
          endpoint: string
          expiration_time?: string | null
          id?: string
          is_active?: boolean
          last_registered_at?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          endpoint?: string
          expiration_time?: string | null
          id?: string
          is_active?: boolean
          last_registered_at?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "web_push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      website_analytics_events: {
        Row: {
          browser_family: string
          device_type: string
          event_type: string
          id: number
          occurred_at: string
          order_id: string | null
          path: string
          referrer_host: string | null
          restaurant_id: string | null
          session_key: string
          utm_campaign: string | null
          utm_medium: string | null
          utm_source: string | null
          visitor_key: string
        }
        ComputedFields: never
        Insert: {
          browser_family?: string
          device_type?: string
          event_type: string
          id?: never
          occurred_at?: string
          order_id?: string | null
          path?: string
          referrer_host?: string | null
          restaurant_id?: string | null
          session_key: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          visitor_key: string
        }
        Update: {
          browser_family?: string
          device_type?: string
          event_type?: string
          id?: never
          occurred_at?: string
          order_id?: string | null
          path?: string
          referrer_host?: string | null
          restaurant_id?: string | null
          session_key?: string
          utm_campaign?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          visitor_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_analytics_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_analytics_events_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_order_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          details: NonNullable<Json>
          event_type: string
          id: number
          order_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type: string
          id?: never
          order_id: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type?: string
          id?: never
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_order_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_add_financial_adjustment: {
        Args: {
          p_account_code: string
          p_balance_delta_syp: number
          p_entity_id: string
          p_entity_type: string
          p_order_id?: string
          p_reason?: string
          p_reference?: string
        }
        Returns: Json
      }
      admin_adjust_company_expense: {
        Args: {
          p_amount_delta_syp: number
          p_correction_reason: string
          p_expense_id: string
        }
        Returns: string
      }
      admin_archive_customer_address: {
        Args: { p_address_id: string; p_customer_id: string; p_reason: string }
        Returns: undefined
      }
      admin_assign_driver_to_order: {
        Args: { p_driver_id: string; p_order_id: string; p_reason: string }
        Returns: Json
      }
      admin_cancel_advertising_campaign: {
        Args: { p_campaign_id: string }
        Returns: undefined
      }
      admin_create_managed_restaurant: {
        Args: {
          p_address_line: string
          p_city: string
          p_description?: string
          p_estimated_prep_minutes?: number
          p_latitude?: number
          p_longitude?: number
          p_management_notes?: string
          p_minimum_order_syp?: number
          p_name: string
          p_online_orders_enabled?: boolean
          p_phone: string
          p_phone_orders_enabled?: boolean
          p_restaurant_portal_enabled?: boolean
          p_slug: string
          p_whatsapp_orders_enabled?: boolean
        }
        Returns: string
      }
      admin_get_advertising_campaigns: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_get_customer_details: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      admin_get_dashboard_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          active_orders: number
          active_restaurants: number
          available_drivers: number
          busy_drivers: number
          cancelled_orders: number
          company_revenue_today_syp: number
          delayed_orders: number
          delivery_fees_today_syp: number
          driver_cash_held_syp: number
          driver_earnings_due_syp: number
          generated_at: string
          report_date: string
          restaurant_commissions_due_syp: number
          restaurant_commissions_today_syp: number
          restaurant_payables_syp: number
          service_breakdown: Json
          timezone_name: string
          today_orders: number
        }[]
      }
      admin_get_financial_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          cash_due_to_company_syp: number
          commission_due_from_restaurant_syp: number
          earnings_due_to_driver_syp: number
          entity_id: string
          entity_name: string
          entity_status: string
          entity_type: string
          last_entry_at: string
          net_balance_syp: number
          payable_to_restaurant_syp: number
          phone: string
        }[]
      }
      admin_get_financial_entity_orders: {
        Args: { p_entity_id: string; p_entity_type: string }
        Returns: {
          cash_balance_syp: number
          delivered_at: string
          driver_earning_balance_syp: number
          order_id: string
          order_number: number
          payment_method: string
          restaurant_commission_due_balance_syp: number
          restaurant_name: string
          restaurant_payable_balance_syp: number
          total_syp: number
        }[]
      }
      admin_get_financial_statement: {
        Args: {
          p_entity_id: string
          p_entity_type: string
          p_from?: string
          p_to?: string
        }
        Returns: {
          account_code: string
          actor_name: string
          amount_syp: number
          balance_delta_syp: number
          created_at: string
          entry_id: number
          entry_type: string
          event_id: string
          note: string
          order_id: string
          order_number: number
          reference: string
          running_balance_syp: number
        }[]
      }
      admin_get_financial_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          driver_cash_due_syp: number
          driver_earnings_due_syp: number
          platform_commission_syp: number
          posted_orders: number
          restaurant_commission_due_syp: number
          restaurant_payable_syp: number
        }[]
      }
      admin_get_management_reports: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      admin_get_notification_center: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_get_operations_center: { Args: { p_limit?: number }; Returns: Json }
      admin_get_order_payment_collection: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount_paid_syp: number
          collection_status: string
          customer_name: string
          customer_phone: string
          delivered_at: string
          driver_id: string
          driver_name: string
          driver_phone: string
          fulfillment_type: string
          last_payment_at: string
          order_id: string
          order_number: number
          order_total_syp: number
          payment_method: string
          payment_status: string
          remaining_due_syp: number
          restaurant_name: string
        }[]
      }
      admin_get_platform_analytics: { Args: { p_days?: number }; Returns: Json }
      admin_get_platform_analytics_settings: {
        Args: Record<PropertyKey, never>
        Returns: {
          retention_days: number
          updated_at: string
          updated_by: string
        }[]
      }
      admin_get_restaurant_commissions: {
        Args: Record<PropertyKey, never>
        Returns: {
          commission_basis_points: number
          commission_is_custom: boolean
          restaurant_id: string
          restaurant_name: string
        }[]
      }
      admin_get_restaurant_locations: {
        Args: Record<PropertyKey, never>
        Returns: {
          address_line: string
          city: string
          latitude: number
          longitude: number
          restaurant_id: string
          restaurant_name: string
          status: string
        }[]
      }
      admin_get_restaurant_management: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_get_revenue_settings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_get_revenue_summary: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          area_fees_syp: number
          company_revenue_syp: number
          delivered_orders: number
          delivery_fees_syp: number
          fulfillment_type: string
          order_channel: string
          restaurant_commission_syp: number
          service_fees_syp: number
        }[]
      }
      admin_get_system_settings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_get_unposted_financial_orders: {
        Args: Record<PropertyKey, never>
        Returns: {
          delivered_at: string
          delivery_fee_syp: number
          discount_syp: number
          driver_id: string
          driver_name: string
          fulfillment_type: string
          order_channel: string
          order_id: string
          order_number: number
          payment_method: string
          payment_status: string
          restaurant_commission_syp: number
          restaurant_id: string
          restaurant_name: string
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      admin_list_active_drivers_for_notifications: {
        Args: Record<PropertyKey, never>
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      admin_list_customers: {
        Args: { p_limit?: number; p_offset?: number; p_search?: string }
        Returns: {
          addresses_count: number
          created_at: string
          customer_id: string
          email: string
          email_confirmed_at: string
          full_name: string
          is_active: boolean
          last_order_at: string
          orders_count: number
          phone: string
          phone_confirmed_at: string
          updated_at: string
        }[]
      }
      admin_list_delivery_proofs: {
        Args: Record<PropertyKey, never>
        Returns: {
          accuracy_meters: number
          assignment_id: string
          driver_name: string
          latitude: number
          longitude: number
          order_id: string
          order_number: number
          proof_storage_path: string
          verified_at: string
        }[]
      }
      admin_list_driver_payout_requests: {
        Args: { p_status?: string }
        Returns: {
          amount_syp: number
          created_at: string
          driver_id: string
          driver_name: string
          driver_note: string
          driver_phone: string
          paid_at: string
          payout_details: string
          payout_method: string
          request_id: string
          review_note: string
          reviewed_at: string
          status: string
        }[]
      }
      admin_pause_advertising_campaign: {
        Args: { p_campaign_id: string }
        Returns: undefined
      }
      admin_post_delivered_order_financials: {
        Args: {
          p_cash_collected_syp?: number
          p_driver_earning_syp?: number
          p_note?: string
          p_order_id: string
        }
        Returns: Json
      }
      admin_publish_advertising_campaign: {
        Args: { p_campaign_id: string }
        Returns: string
      }
      admin_purge_expired_platform_analytics: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_queue_notification_test: {
        Args: { p_channel: string }
        Returns: string
      }
      admin_record_company_expense: {
        Args: {
          p_amount_syp: number
          p_category: string
          p_description: string
          p_expense_date: string
          p_reference?: string
        }
        Returns: string
      }
      admin_record_financial_movement: {
        Args: {
          p_amount_syp: number
          p_entity_id: string
          p_entity_type: string
          p_movement_type: string
          p_note?: string
          p_order_id?: string
          p_reference?: string
        }
        Returns: Json
      }
      admin_record_order_cash_collection: {
        Args: {
          p_amount_syp: number
          p_note?: string
          p_order_id: string
          p_reference?: string
        }
        Returns: Json
      }
      admin_record_order_intervention: {
        Args: {
          p_details?: Json
          p_event_type: string
          p_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      admin_register_notification_test_push_token: {
        Args: { p_platform?: string; p_token: string }
        Returns: undefined
      }
      admin_resume_advertising_campaign: {
        Args: { p_campaign_id: string }
        Returns: undefined
      }
      admin_retry_notification: {
        Args: { p_notification_id: string }
        Returns: string
      }
      admin_review_driver_payout_request: {
        Args: {
          p_decision: string
          p_request_id: string
          p_review_note?: string
        }
        Returns: Json
      }
      admin_review_driver_profile_change_request: {
        Args: {
          p_decision: string
          p_rejection_reason?: string
          p_request_id: string
        }
        Returns: undefined
      }
      admin_save_advertising_campaign: {
        Args: {
          p_action_label: string
          p_action_url: string
          p_audience: string
          p_body: string
          p_campaign_id: string
          p_image_url: string
          p_scheduled_at: string
          p_send_push: boolean
          p_show_on_website: boolean
          p_title: string
        }
        Returns: string
      }
      admin_save_notification_template: {
        Args: {
          p_body_template: string
          p_channel: string
          p_event_key: string
          p_is_enabled: boolean
          p_title_template: string
        }
        Returns: string
      }
      admin_send_driver_notification: {
        Args: { p_body: string; p_target_user_id?: string; p_title: string }
        Returns: number
      }
      admin_set_restaurant_commission: {
        Args: {
          p_commission_basis_points: number
          p_is_custom: boolean
          p_restaurant_id: string
        }
        Returns: undefined
      }
      admin_set_restaurant_hours: {
        Args: { p_hours: Json; p_restaurant_id: string }
        Returns: undefined
      }
      admin_set_restaurant_member_by_identity: {
        Args: {
          p_access_level: string
          p_enabled?: boolean
          p_identity: string
          p_restaurant_id: string
        }
        Returns: Json
      }
      admin_set_restaurant_status: {
        Args: { p_reason: string; p_restaurant_id: string; p_status: string }
        Returns: undefined
      }
      admin_set_system_setting: {
        Args: { p_enabled: boolean; p_setting_key: string }
        Returns: Json
      }
      admin_update_customer_address: {
        Args: {
          p_address_id: string
          p_address_line: string
          p_apartment: string
          p_building: string
          p_customer_id: string
          p_delivery_notes: string
          p_floor: string
          p_is_default: boolean
          p_label: string
          p_latitude: number
          p_longitude: number
          p_reason: string
          p_recipient_name: string
          p_recipient_phone: string
        }
        Returns: undefined
      }
      admin_update_customer_profile: {
        Args: {
          p_customer_id: string
          p_full_name: string
          p_is_active: boolean
          p_reason: string
        }
        Returns: undefined
      }
      admin_update_notification_channel: {
        Args: {
          p_channel: string
          p_enabled: boolean
          p_integration_status: string
        }
        Returns: undefined
      }
      admin_update_platform_analytics_retention: {
        Args: { p_retention_days: number }
        Returns: Json
      }
      admin_update_restaurant_profile: {
        Args: {
          p_address_line: string
          p_city: string
          p_description: string
          p_estimated_prep_minutes: number
          p_latitude: number
          p_longitude: number
          p_management_notes: string
          p_minimum_order_syp: number
          p_name: string
          p_online_orders_enabled: boolean
          p_phone: string
          p_phone_orders_enabled: boolean
          p_restaurant_id: string
          p_restaurant_portal_enabled: boolean
          p_slug: string
          p_whatsapp_orders_enabled: boolean
        }
        Returns: undefined
      }
      admin_update_revenue_settings: {
        Args: {
          p_default_commission_basis_points: number
          p_promotions_enabled: boolean
          p_restaurant_subscriptions_enabled: boolean
        }
        Returns: undefined
      }
      can_manage_restaurant: {
        Args: { target_restaurant_id: string }
        Returns: boolean
      }
      can_manage_restaurant_settings: {
        Args: { target_restaurant_id: string }
        Returns: boolean
      }
      claim_notification_deliveries: {
        Args: { p_limit?: number }
        Returns: {
          attempt_number: number
          body: string
          channel: string
          data: Json
          email: string
          notification_id: string
          phone: string
          provider: string
          push_tokens: string[]
          title: string
          user_id: string
        }[]
      }
      cleanup_driver_daily_order_stats: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      complete_notification_delivery: {
        Args: {
          p_error_code?: string
          p_notification_id: string
          p_outcome: string
          p_provider?: string
          p_provider_message_id?: string
          p_retry_seconds?: number
        }
        Returns: undefined
      }
      create_customer_direct_delivery_order: {
        Args: {
          p_customer_notes?: string
          p_driver_notes?: string
          p_dropoff_contact_name?: string
          p_dropoff_contact_phone?: string
          p_dropoff_snapshot: Json
          p_item_description: string
          p_pickup_contact_name?: string
          p_pickup_contact_phone?: string
          p_pickup_snapshot: Json
          p_purchase_required?: boolean
          p_quote_id: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          total_syp: number
        }[]
      }
      create_customer_direct_delivery_order_session23: {
        Args: {
          p_customer_notes?: string
          p_driver_notes?: string
          p_dropoff_contact_name: string
          p_dropoff_contact_phone: string
          p_dropoff_snapshot: Json
          p_general_order_notes?: string
          p_item_description: string
          p_pickup_contact_name: string
          p_pickup_contact_phone: string
          p_pickup_snapshot: Json
          p_purchase_required?: boolean
          p_quote_id: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          total_syp: number
        }[]
      }
      create_customer_order: {
        Args: {
          p_address_id: string
          p_customer_notes?: string
          p_items: Json
          p_payment_method?: string
          p_restaurant_id: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      create_customer_order_with_fulfillment: {
        Args: {
          p_address_id: string
          p_driver_notes?: string
          p_fulfillment_type: string
          p_items: Json
          p_payment_method?: string
          p_restaurant_id: string
          p_restaurant_notes?: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      create_customer_order_with_fulfillment_session23: {
        Args: {
          p_address_id: string
          p_driver_notes?: string
          p_fulfillment_type: string
          p_general_order_notes?: string
          p_items: Json
          p_payment_method?: string
          p_restaurant_id: string
          p_restaurant_notes?: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      create_customer_order_with_notes: {
        Args: {
          p_address_id: string
          p_driver_notes?: string
          p_items: Json
          p_payment_method?: string
          p_restaurant_id: string
          p_restaurant_notes?: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      create_customer_phone_order: {
        Args: {
          p_address_id: string
          p_contact_mode: string
          p_customer_notes?: string
          p_driver_notes?: string
          p_expected_restaurant_amount_syp?: number
          p_request_description: string
          p_restaurant_id: string
          p_route_quote_id: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          total_syp: number
        }[]
      }
      create_customer_phone_order_session23: {
        Args: {
          p_address_id: string
          p_contact_mode: string
          p_customer_notes?: string
          p_driver_notes?: string
          p_expected_restaurant_amount_syp?: number
          p_general_order_notes?: string
          p_request_description: string
          p_restaurant_id: string
          p_route_quote_id: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          service_fee_syp: number
          total_syp: number
        }[]
      }
      create_customer_whatsapp_order: {
        Args: {
          p_address_id: string
          p_driver_notes?: string
          p_fulfillment_type: string
          p_items: Json
          p_payment_method?: string
          p_restaurant_id: string
          p_restaurant_notes?: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          restaurant_phone: string
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      create_customer_whatsapp_order_session23: {
        Args: {
          p_address_id: string
          p_driver_notes?: string
          p_fulfillment_type: string
          p_general_order_notes?: string
          p_items: Json
          p_payment_method?: string
          p_restaurant_id: string
          p_restaurant_notes?: string
        }
        Returns: {
          delivery_fee_syp: number
          order_id: string
          order_number: number
          restaurant_phone: string
          service_fee_syp: number
          subtotal_syp: number
          total_syp: number
        }[]
      }
      customer_create_support_ticket: {
        Args: {
          p_category: string
          p_description: string
          p_order_id: string
          p_subject: string
        }
        Returns: string
      }
      customer_issue_delivery_otp: {
        Args: { p_order_id: string }
        Returns: Json
      }
      customer_phone_verification_required: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      customer_record_website_order_conversion: {
        Args: {
          p_analytics_consent?: boolean
          p_order_id: string
          p_session_key: string
          p_visitor_key: string
        }
        Returns: boolean
      }
      customer_reply_support_ticket: {
        Args: { p_message: string; p_ticket_id: string }
        Returns: undefined
      }
      customer_respond_direct_purchase_quote: {
        Args: { p_approve: boolean; p_order_id: string }
        Returns: undefined
      }
      customer_respond_phone_order_quote: {
        Args: { p_approve: boolean; p_order_id: string }
        Returns: {
          approval_status: string
          contact_mode: string
          created_at: string
          customer_approved_amount_syp: number | null
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          expected_restaurant_amount_syp: number
          order_id: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          quoted_restaurant_amount_syp: number | null
          request_description: string
          restaurant_availability: string
          restaurant_phone_snapshot: string | null
          updated_at: string
          workflow_status: string
        }
        SetofOptions: {
          from: "*"
          to: "phone_order_details"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      customer_submit_order_ratings: {
        Args: {
          p_comment?: string
          p_delivery_rating?: number
          p_driver_rating?: number
          p_order_id: string
          p_restaurant_rating?: number
        }
        Returns: Json
      }
      dispatch_defer_direct_order: {
        Args: { p_order_id: string; p_reason: string }
        Returns: undefined
      }
      dispatch_defer_order: {
        Args: {
          p_cycle_exhausted?: boolean
          p_order_id: string
          p_reason: string
          p_retry_seconds?: number
        }
        Returns: Json
      }
      dispatch_expire_offers: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispatch_get_candidates: {
        Args: {
          p_exclude_tried?: boolean
          p_limit?: number
          p_max_location_age_seconds?: number
          p_order_id: string
        }
        Returns: {
          driver_id: string
          latitude: number
          location_received_at: string
          longitude: number
          service_zone_id: string
        }[]
      }
      dispatch_get_candidates_in_radius: {
        Args: {
          p_exclude_tried?: boolean
          p_limit?: number
          p_max_location_age_seconds?: number
          p_order_id: string
          p_radius_meters?: number
        }
        Returns: {
          driver_id: string
          latitude: number
          location_received_at: string
          longitude: number
          service_zone_id: string
        }[]
      }
      dispatch_get_direct_driver_candidates: {
        Args: { p_limit?: number; p_order_id: string }
        Returns: {
          driver_id: string
          latitude: number
          location_received_at: string
          longitude: number
        }[]
      }
      dispatch_get_due_direct_orders: {
        Args: { p_limit?: number }
        Returns: {
          attempt_count: number
          dispatch_cycle: number
          dropoff_latitude: number
          dropoff_longitude: number
          order_id: string
          order_number: number
          pickup_latitude: number
          pickup_longitude: number
          zone_id: string
        }[]
      }
      dispatch_get_due_orders: {
        Args: { p_limit?: number }
        Returns: {
          attempt_count: number
          delivery_latitude: number
          delivery_longitude: number
          dispatch_cycle: number
          order_id: string
          order_number: number
          pickup_latitude: number
          pickup_longitude: number
          restaurant_id: string
          restaurant_name: string
        }[]
      }
      dispatch_offer_direct_driver: {
        Args: {
          p_driver_id: string
          p_eta_seconds: number
          p_location_max_age_seconds?: number
          p_order_id: string
          p_response_window_seconds?: number
          p_route_distance_meters: number
        }
        Returns: Json
      }
      dispatch_offer_driver: {
        Args: {
          p_driver_id: string
          p_eta_seconds: number
          p_location_max_age_seconds?: number
          p_order_id: string
          p_response_window_seconds?: number
          p_route_distance_meters: number
        }
        Returns: Json
      }
      driver_admin_approve_rehire: {
        Args: { p_driver_id: string }
        Returns: Json
      }
      driver_admin_reactivate: {
        Args: { p_driver_id: string; p_reason?: string }
        Returns: Json
      }
      driver_admin_request_rehire: {
        Args: { p_driver_id: string; p_reason: string }
        Returns: Json
      }
      driver_admin_review_application: {
        Args: {
          p_application_id: string
          p_decision: string
          p_rejection_reason?: string
        }
        Returns: Json
      }
      driver_admin_review_document: {
        Args: {
          p_decision: string
          p_document_id: string
          p_rejection_reason?: string
        }
        Returns: Json
      }
      driver_admin_set_service_zone: {
        Args: { p_driver_id: string; p_service_zone_id: string }
        Returns: Json
      }
      driver_admin_suspend: {
        Args: { p_driver_id: string; p_reason?: string }
        Returns: Json
      }
      driver_admin_terminate: {
        Args: { p_driver_id: string; p_reason: string }
        Returns: Json
      }
      driver_confirm_delivery: {
        Args: {
          p_accuracy_meters: number
          p_assignment_id: string
          p_code: string
          p_latitude: number
          p_longitude: number
          p_proof_storage_path?: string
        }
        Returns: Json
      }
      driver_confirm_direct_purchase: {
        Args: { p_notes?: string; p_order_id: string }
        Returns: undefined
      }
      driver_get_wallet: { Args: Record<PropertyKey, never>; Returns: Json }
      driver_mark_phone_order_purchased: {
        Args: { p_order_id: string }
        Returns: {
          approval_status: string
          contact_mode: string
          created_at: string
          customer_approved_amount_syp: number | null
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          expected_restaurant_amount_syp: number
          order_id: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          quoted_restaurant_amount_syp: number | null
          request_description: string
          restaurant_availability: string
          restaurant_phone_snapshot: string | null
          updated_at: string
          workflow_status: string
        }
        SetofOptions: {
          from: "*"
          to: "phone_order_details"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      driver_mark_phone_restaurant_unavailable: {
        Args: { p_order_id: string }
        Returns: {
          approval_status: string
          contact_mode: string
          created_at: string
          customer_approved_amount_syp: number | null
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          expected_restaurant_amount_syp: number
          order_id: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          quoted_restaurant_amount_syp: number | null
          request_description: string
          restaurant_availability: string
          restaurant_phone_snapshot: string | null
          updated_at: string
          workflow_status: string
        }
        SetofOptions: {
          from: "*"
          to: "phone_order_details"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      driver_publish_live_location: {
        Args: {
          p_accuracy_meters?: number
          p_assignment_id: string
          p_heading_degrees?: number
          p_latitude: number
          p_longitude: number
          p_recorded_at?: string
          p_speed_mps?: number
        }
        Returns: Json
      }
      driver_record_delivery_milestone: {
        Args: {
          p_assignment_id: string
          p_failure_reason?: string
          p_milestone: string
        }
        Returns: Json
      }
      driver_record_dispatch_location: {
        Args: {
          p_accuracy_meters?: number
          p_heading_degrees?: number
          p_latitude: number
          p_longitude: number
          p_speed_mps?: number
        }
        Returns: Json
      }
      driver_respond_to_assignment: {
        Args: { p_accept: boolean; p_assignment_id: string }
        Returns: Json
      }
      driver_set_availability: { Args: { p_available: boolean }; Returns: Json }
      driver_submit_direct_purchase_quote: {
        Args: { p_amount_syp: number; p_notes?: string; p_order_id: string }
        Returns: undefined
      }
      driver_submit_phone_order_quote: {
        Args: { p_order_id: string; p_quoted_amount_syp: number }
        Returns: {
          approval_status: string
          contact_mode: string
          created_at: string
          customer_approved_amount_syp: number | null
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          expected_restaurant_amount_syp: number
          order_id: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          quoted_restaurant_amount_syp: number | null
          request_description: string
          restaurant_availability: string
          restaurant_phone_snapshot: string | null
          updated_at: string
          workflow_status: string
        }
        SetofOptions: {
          from: "*"
          to: "phone_order_details"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      driver_update_delivery_status: {
        Args: { p_assignment_id: string; p_new_status: string }
        Returns: Json
      }
      enqueue_in_app_notification: {
        Args: {
          p_body: string
          p_data?: Json
          p_event_key: string
          p_title: string
          p_user_id: string
        }
        Returns: undefined
      }
      get_active_order_contact: { Args: { p_order_id: string }; Returns: Json }
      get_active_public_advertising_campaigns: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_admin_driver_order_statistics: {
        Args: { p_from?: string; p_to?: string }
        Returns: Json
      }
      get_customer_delivery_quote_inputs: {
        Args: { p_address_id: string; p_restaurant_id: string }
        Returns: {
          address_id: string
          area_fee_syp: number
          base_fee_syp: number
          customer_id: string
          delivery_latitude: number
          delivery_longitude: number
          minimum_fee_syp: number
          per_km_fee_syp: number
          pickup_latitude: number
          pickup_longitude: number
          pricing_rule_id: string
          restaurant_id: string
          rule_name: string
          service_fee_syp: number
          zone_id: string
        }[]
      }
      get_customer_direct_delivery_quote_inputs: {
        Args: {
          p_dropoff_latitude: number
          p_dropoff_longitude: number
          p_pickup_latitude: number
          p_pickup_longitude: number
        }
        Returns: {
          area_fee_syp: number
          base_fee_syp: number
          customer_id: string
          minimum_fee_syp: number
          per_km_fee_syp: number
          pricing_rule_id: string
          rule_name: string
          service_fee_syp: number
          zone_id: string
        }[]
      }
      get_customer_live_driver_location: {
        Args: { p_order_id: string }
        Returns: {
          accuracy_meters: number
          assignment_id: string
          driver_name: string
          heading_degrees: number
          is_fresh: boolean
          latitude: number
          longitude: number
          received_at: string
          recorded_at: string
        }[]
      }
      get_customer_order_history: { Args: { p_limit?: number }; Returns: Json }
      get_customer_order_tracking: {
        Args: { p_order_id: string }
        Returns: Json
      }
      get_customer_phone_order_state: {
        Args: { p_order_id: string }
        Returns: {
          approval_status: string
          contact_mode: string
          created_at: string
          customer_approved_amount_syp: number | null
          customer_notes: string | null
          customer_responded_at: string | null
          driver_notes: string | null
          expected_restaurant_amount_syp: number
          order_id: string
          purchased_at: string | null
          quoted_at: string | null
          quoted_by_driver_id: string | null
          quoted_restaurant_amount_syp: number | null
          request_description: string
          restaurant_availability: string
          restaurant_phone_snapshot: string | null
          updated_at: string
          workflow_status: string
        }
        SetofOptions: {
          from: "*"
          to: "phone_order_details"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_enabled_order_services: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_driver_order_statistics: {
        Args: { p_from?: string; p_to?: string }
        Returns: Json
      }
      get_my_notification_preferences: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_nearby_restaurants: {
        Args: { p_latitude: number; p_limit?: number; p_longitude: number }
        Returns: {
          address_line: string
          city: string
          cover_path: string
          delivery_zone_name: string
          description: string
          distance_meters: number
          estimated_prep_minutes: number
          is_deliverable: boolean
          is_open_now: boolean
          logo_path: string
          name: string
          online_orders_enabled: boolean
          phone_orders_enabled: boolean
          restaurant_id: string
          slug: string
          whatsapp_orders_enabled: boolean
        }[]
      }
      get_order_contact_details: {
        Args: { target_order_id: string }
        Returns: {
          customer_name: string
          customer_phone: string
          driver_name: string
          driver_phone: string
        }[]
      }
      get_staff_live_driver_locations: {
        Args: Record<PropertyKey, never>
        Returns: {
          accuracy_meters: number
          assignment_id: string
          driver_id: string
          driver_name: string
          is_fresh: boolean
          latitude: number
          longitude: number
          order_id: string
          order_number: number
          phone: string
          received_at: string
          recorded_at: string
        }[]
      }
      has_role: { Args: { role_code: string }; Returns: boolean }
      is_company_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_non_customer_service_profile: {
        Args: { target_user_id: string }
        Returns: boolean
      }
      is_order_assigned_driver: {
        Args: { target_order_id: string }
        Returns: boolean
      }
      is_order_customer: { Args: { target_order_id: string }; Returns: boolean }
      is_support_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_system_setting_enabled: {
        Args: { p_setting_key: string }
        Returns: boolean
      }
      lookup_auth_user_id_by_phone: {
        Args: { p_phone: string }
        Returns: string
      }
      mark_customer_whatsapp_order_opened: {
        Args: { p_order_id: string }
        Returns: undefined
      }
      notification_template_event_key: {
        Args: { p_event_key: string }
        Returns: string
      }
      record_advertising_campaign_click: {
        Args: { p_campaign_id: string }
        Returns: undefined
      }
      record_platform_qr_scan: {
        Args: {
          p_browser_family?: string
          p_campaign?: string
          p_device_type?: string
          p_public_code: string
          p_session_key?: string
          p_source?: string
          p_visitor_key?: string
        }
        Returns: boolean
      }
      record_restaurant_qr_scan: {
        Args: {
          p_browser_family?: string
          p_campaign?: string
          p_coarse_region?: string
          p_device_type?: string
          p_public_code: string
          p_session_key?: string
          p_source?: string
          p_visitor_key?: string
        }
        Returns: boolean
      }
      record_website_analytics_event: {
        Args: {
          p_analytics_consent?: boolean
          p_browser_family?: string
          p_device_type?: string
          p_event_type: string
          p_path?: string
          p_referrer_host?: string
          p_restaurant_id?: string
          p_session_key: string
          p_utm_campaign?: string
          p_utm_medium?: string
          p_utm_source?: string
          p_visitor_key: string
        }
        Returns: boolean
      }
      register_my_push_token: {
        Args: { p_platform: string; p_token: string }
        Returns: string
      }
      register_my_web_push_subscription: {
        Args: {
          p_auth_key: string
          p_endpoint: string
          p_expiration_time?: string
          p_p256dh: string
        }
        Returns: string
      }
      remove_my_push_token: { Args: { p_token: string }; Returns: undefined }
      remove_my_web_push_subscription: {
        Args: { p_endpoint: string }
        Returns: undefined
      }
      resolve_platform_qr: { Args: { p_public_code: string }; Returns: boolean }
      resolve_restaurant_qr: {
        Args: { p_public_code: string }
        Returns: {
          restaurant_id: string
          restaurant_name: string
          restaurant_slug: string
        }[]
      }
      restaurant_respond_whatsapp_order: {
        Args: { p_order_id: string; p_response: string }
        Returns: {
          address_id: string | null
          area_fee_minor: number
          cancelled_at: string | null
          confirmed_at: string | null
          created_at: string
          currency_code: string
          customer_id: string
          customer_notes: string | null
          delivered_at: string | null
          delivery_address_snapshot: NonNullable<Json>
          delivery_distance_meters: number | null
          delivery_duration_seconds: number | null
          delivery_fee_minor: number
          delivery_location: unknown
          delivery_pricing_rule_id: string | null
          delivery_pricing_snapshot: NonNullable<Json>
          delivery_route_provider: string | null
          delivery_route_quote_id: string | null
          discount_minor: number
          driver_notes: string | null
          driver_payout_minor: number
          fulfillment_type: string
          general_order_notes: string | null
          id: string
          order_channel: string
          order_number: number
          payment_method: string
          payment_status: string
          pickup_address_snapshot: Json | null
          pickup_location: unknown
          placed_at: string
          ready_at: string | null
          restaurant_commission_minor: number
          restaurant_id: string | null
          restaurant_notes: string | null
          service_fee_minor: number
          status: string
          subtotal_minor: number
          total_minor: number
          updated_at: string
          whatsapp_opened_at: string | null
          whatsapp_response_at: string | null
          whatsapp_status: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      restaurant_update_order_status: {
        Args: { p_new_status: string; p_order_id: string }
        Returns: {
          address_id: string | null
          area_fee_minor: number
          cancelled_at: string | null
          confirmed_at: string | null
          created_at: string
          currency_code: string
          customer_id: string
          customer_notes: string | null
          delivered_at: string | null
          delivery_address_snapshot: NonNullable<Json>
          delivery_distance_meters: number | null
          delivery_duration_seconds: number | null
          delivery_fee_minor: number
          delivery_location: unknown
          delivery_pricing_rule_id: string | null
          delivery_pricing_snapshot: NonNullable<Json>
          delivery_route_provider: string | null
          delivery_route_quote_id: string | null
          discount_minor: number
          driver_notes: string | null
          driver_payout_minor: number
          fulfillment_type: string
          general_order_notes: string | null
          id: string
          order_channel: string
          order_number: number
          payment_method: string
          payment_status: string
          pickup_address_snapshot: Json | null
          pickup_location: unknown
          placed_at: string
          ready_at: string | null
          restaurant_commission_minor: number
          restaurant_id: string | null
          restaurant_notes: string | null
          service_fee_minor: number
          status: string
          subtotal_minor: number
          total_minor: number
          updated_at: string
          whatsapp_opened_at: string | null
          whatsapp_response_at: string | null
          whatsapp_status: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      review_restaurant_application: {
        Args: {
          p_decision: string
          p_rejection_note?: string
          p_restaurant_id: string
        }
        Returns: undefined
      }
      save_customer_address: {
        Args: {
          p_address_line: string
          p_apartment: string
          p_building: string
          p_delivery_notes: string
          p_floor: string
          p_is_default?: boolean
          p_label: string
          p_latitude: number
          p_longitude: number
          p_recipient_name: string
          p_recipient_phone: string
        }
        Returns: string
      }
      save_delivery_route_quote: {
        Args: {
          p_address_id: string
          p_customer_id: string
          p_delivery_latitude: number
          p_delivery_longitude: number
          p_distance_meters: number
          p_duration_seconds: number
          p_pickup_latitude: number
          p_pickup_longitude: number
          p_pricing_rule_id: string
          p_provider: string
          p_restaurant_id: string
        }
        Returns: {
          delivery_fee_syp: number
          expires_at: string
          quote_id: string
          service_fee_syp: number
        }[]
      }
      save_direct_delivery_route_quote: {
        Args: {
          p_customer_id: string
          p_distance_meters: number
          p_dropoff_latitude: number
          p_dropoff_longitude: number
          p_duration_seconds: number
          p_pickup_latitude: number
          p_pickup_longitude: number
          p_pricing_rule_id: string
          p_provider: string
          p_zone_id: string
        }
        Returns: {
          delivery_fee_syp: number
          distance_meters: number
          duration_seconds: number
          expires_at: string
          provider: string
          quote_id: string
          service_fee_syp: number
        }[]
      }
      set_customer_default_address: {
        Args: { p_address_id: string }
        Returns: undefined
      }
      set_my_notification_preference: {
        Args: { p_channel: string; p_enabled: boolean }
        Returns: undefined
      }
      set_restaurant_member: {
        Args: {
          p_access_level: string
          p_enabled?: boolean
          p_restaurant_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      submit_driver_application_secure: {
        Args: {
          p_city: string
          p_email: string
          p_full_name: string
          p_phone: string
          p_plate_number: string
          p_recovery_secret: string
          p_vehicle_type: string
        }
        Returns: string
      }
      submit_driver_profile_change_request: {
        Args: { p_changes: Json }
        Returns: string
      }
      submit_restaurant_application: {
        Args: {
          p_address_line: string
          p_city: string
          p_description: string
          p_latitude?: number
          p_longitude?: number
          p_name: string
          p_phone: string
          p_slug: string
        }
        Returns: string
      }
      support_get_agents: { Args: Record<PropertyKey, never>; Returns: Json }
      support_get_rating_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      support_get_ticket_queue: {
        Args: { p_limit?: number; p_status?: string }
        Returns: Json
      }
      support_update_ticket:
        | {
            Args: {
              p_action: string
              p_assigned_to?: string
              p_message?: string
              p_priority?: string
              p_status?: string
              p_ticket_id: string
            }
            Returns: undefined
          }
        | {
            Args: {
              p_assigned_to?: string
              p_is_internal?: boolean
              p_message?: string
              p_priority?: string
              p_resolution_summary?: string
              p_status?: string
              p_ticket_id: string
            }
            Returns: undefined
          }
      verify_driver_recovery_secret: {
        Args: { p_phone: string; p_secret: string }
        Returns: string
      }
      worker_claim_advertising_push_deliveries: {
        Args: { p_limit?: number }
        Returns: {
          action_url: string
          attempt_number: number
          body: string
          campaign_id: string
          delivery_id: string
          expo_push_tokens: string[]
          image_url: string
          title: string
          transport: string
          user_id: string
          web_push_subscriptions: Json
        }[]
      }
      worker_complete_advertising_push_delivery: {
        Args: {
          p_delivery_id: string
          p_error_code?: string
          p_outcome: string
          p_provider_message_id?: string
          p_retry_seconds?: number
        }
        Returns: undefined
      }
      worker_deactivate_invalid_push_token: {
        Args: { p_token: string }
        Returns: undefined
      }
      worker_deactivate_web_push_subscription: {
        Args: { p_endpoint: string }
        Returns: undefined
      }
      worker_expand_advertising_campaigns: {
        Args: { p_batch_size?: number; p_campaign_limit?: number }
        Returns: Json
      }
      get_my_driver_daily_earnings_history: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
