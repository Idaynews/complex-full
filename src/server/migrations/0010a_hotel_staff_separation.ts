import type { Knex } from 'knex';

const DEMO_RESTAURANT_ID = 'rest_sillage_01';

const DEMO_HOTEL_EMPLOYEES = [
  {
    id: 'hemp_dir_01',
    matricule: 'HTL-001',
    full_name: 'Nadia Konan',
    department: 'DIRECTION',
    job_title: 'Directeur d’hôtel',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 650000,
    shift_label: 'Journée (08h-17h)',
    phone: '+225 07 01 10 20 01',
    email: 'direction.hotel@lesillage.ci',
    hire_date: '2024-03-01',
    emergency_contact: 'M. Konan — +225 05 01 22 33 44',
    notes: 'Responsable exploitation hébergement, qualité et budget hôtel.',
  },
  {
    id: 'hemp_rec_01',
    matricule: 'HTL-002',
    full_name: 'Awa Diallo',
    department: 'RECEPTION',
    job_title: 'Chef de réception',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 380000,
    shift_label: 'Matin (06h-14h)',
    phone: '+225 07 02 11 22 02',
    email: 'reception.chef@lesillage.ci',
    hire_date: '2024-05-15',
    emergency_contact: 'Mme Diallo — +225 01 40 55 66 77',
    notes: 'Coordination planning chambres, arrivées VIP et caisse réception.',
  },
  {
    id: 'hemp_rec_02',
    matricule: 'HTL-003',
    full_name: 'Kévin Assi',
    department: 'RECEPTION',
    job_title: 'Réceptionniste',
    contract_type: 'CDD',
    employment_status: 'ACTIVE',
    base_salary_xof: 220000,
    shift_label: 'Soir (14h-22h)',
    phone: '+225 07 03 12 23 03',
    email: 'kevin.reception@lesillage.ci',
    hire_date: '2025-01-10',
    emergency_contact: 'Mme Assi — +225 05 44 12 98 00',
    notes: 'Accueil, check-in/out et facturation folios.',
  },
  {
    id: 'hemp_ngt_01',
    matricule: 'HTL-004',
    full_name: 'Benoît Traoré',
    department: 'NIGHT_AUDIT',
    job_title: 'Veilleur de nuit (Night Auditor)',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 260000,
    shift_label: 'Nuit (22h-06h)',
    phone: '+225 07 04 13 24 04',
    email: 'nuit.hotel@lesillage.ci',
    hire_date: '2024-08-01',
    emergency_contact: 'M. Traoré — +225 07 88 45 12 30',
    notes: 'Clôture de nuit PMS, arrivées tardives et ronde de sécurité.',
  },
  {
    id: 'hemp_hsk_01',
    matricule: 'HTL-005',
    full_name: 'Fatou Coulibaly',
    department: 'HOUSEKEEPING',
    job_title: 'Gouvernante générale',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 300000,
    shift_label: 'Journée (08h-17h)',
    phone: '+225 07 05 14 25 05',
    email: 'gouvernante@lesillage.ci',
    hire_date: '2024-04-01',
    emergency_contact: 'M. Coulibaly — +225 05 10 20 30 40',
    notes: 'Contrôle propreté des chambres, stock linge et produits d’accueil.',
  },
  {
    id: 'hemp_hsk_02',
    matricule: 'HTL-006',
    full_name: 'Clarisse N’Guessan',
    department: 'HOUSEKEEPING',
    job_title: 'Femme / Valet de chambre',
    contract_type: 'CDD',
    employment_status: 'ACTIVE',
    base_salary_xof: 165000,
    shift_label: 'Matin (06h-14h)',
    phone: '+225 07 06 15 26 06',
    email: '',
    hire_date: '2025-02-03',
    emergency_contact: 'Mme N’Guessan — +225 01 23 45 67 89',
    notes: 'Remise en état étages 1 et 2, minibar.',
  },
  {
    id: 'hemp_con_01',
    matricule: 'HTL-007',
    full_name: 'Samuel Ouattara',
    department: 'CONCIERGE',
    job_title: 'Concierge / Bagagiste',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 195000,
    shift_label: 'Rotation',
    phone: '+225 07 07 16 27 07',
    email: 'concierge@lesillage.ci',
    hire_date: '2024-09-12',
    emergency_contact: 'M. Ouattara — +225 07 55 44 33 22',
    notes: 'Transferts aéroport, bagagerie et demandes VIP.',
  },
  {
    id: 'hemp_mnt_01',
    matricule: 'HTL-008',
    full_name: 'Serge Koffi',
    department: 'MAINTENANCE',
    job_title: 'Technicien de maintenance',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 250000,
    shift_label: 'Journée (08h-17h)',
    phone: '+225 07 08 17 28 08',
    email: 'maintenance.hotel@lesillage.ci',
    hire_date: '2024-06-01',
    emergency_contact: 'Mme Koffi — +225 05 66 77 88 99',
    notes: 'Climatisation, plomberie, électricité et serrures électroniques.',
  },
  {
    id: 'hemp_sec_01',
    matricule: 'HTL-009',
    full_name: 'Moussa Bamba',
    department: 'SECURITY',
    job_title: 'Agent de sécurité',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 175000,
    shift_label: 'Rotation',
    phone: '+225 07 09 18 29 09',
    email: '',
    hire_date: '2024-07-15',
    emergency_contact: 'M. Bamba — +225 01 99 88 77 66',
    notes: 'Contrôle d’accès hall, parking et vidéosurveillance.',
  },
  {
    id: 'hemp_com_01',
    matricule: 'HTL-010',
    full_name: 'Inès Aka',
    department: 'COMMERCIAL',
    job_title: 'Responsable commercial & séminaires',
    contract_type: 'CDI',
    employment_status: 'ACTIVE',
    base_salary_xof: 420000,
    shift_label: 'Journée (08h-17h)',
    phone: '+225 07 10 19 30 10',
    email: 'commercial.hotel@lesillage.ci',
    hire_date: '2024-10-01',
    emergency_contact: 'M. Aka — +225 07 11 33 55 77',
    notes: 'Contrats entreprises B2B, agences de voyage et groupes.',
  },
];

export async function up(knex: Knex): Promise<void> {
  // 1. Add entity_scope to restaurant_members to strictly separate HOTEL vs RESTAURANT vs GROUP accounts
  if (await knex.schema.hasTable('restaurant_members')) {
    const hasScope = await knex.schema.hasColumn('restaurant_members', 'entity_scope');
    if (!hasScope) {
      await knex.schema.alterTable('restaurant_members', (table) => {
        table.string('entity_scope', 20).notNullable().defaultTo('RESTAURANT').index();
      });
    }
    // Owners oversee both entities across the complex
    await knex('restaurant_members')
      .where({ role: 'OWNER' })
      .update({ entity_scope: 'GROUP' });
  }

  // 2. Create dedicated hotel_employees table (completely independent from restaurant staff)
  if (!(await knex.schema.hasTable('hotel_employees'))) {
    await knex.schema.createTable('hotel_employees', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('matricule', 40).notNullable().defaultTo('');
      table.string('full_name', 160).notNullable();
      table.string('department', 40).notNullable().defaultTo('RECEPTION');
      table.string('job_title', 120).notNullable();
      table.string('contract_type', 20).notNullable().defaultTo('CDI');
      table.string('employment_status', 20).notNullable().defaultTo('ACTIVE');
      table.integer('base_salary_xof').notNullable().defaultTo(0);
      table.string('shift_label', 80).notNullable().defaultTo('');
      table.string('phone', 60).notNullable().defaultTo('');
      table.string('email', 160).notNullable().defaultTo('');
      table.string('hire_date', 20).notNullable().defaultTo('');
      table.string('emergency_contact', 160).notNullable().defaultTo('');
      table.text('notes').notNullable().defaultTo('');
      table.string('linked_user_id', 120).nullable().index();
      table.string('linked_member_id', 120).nullable().index();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'department'], 'idx_hotel_employees_rest_dept');
      table.index(['restaurant_id', 'employment_status'], 'idx_hotel_employees_rest_status');
    });
  }

  // 3. Link hotel_payroll_entries optionally to hotel_employees
  if (await knex.schema.hasTable('hotel_payroll_entries')) {
    const hasEmployeeId = await knex.schema.hasColumn('hotel_payroll_entries', 'employee_id');
    if (!hasEmployeeId) {
      await knex.schema.alterTable('hotel_payroll_entries', (table) => {
        table.string('employee_id', 120).nullable().index();
      });
    }
  }

  // 4. Idempotently seed realistic hotel employees for the demo complex (only if none exist yet)
  if (
    (await knex.schema.hasTable('restaurants')) &&
    (await knex.schema.hasTable('hotel_employees'))
  ) {
    const demoRest = await knex('restaurants').where({ id: DEMO_RESTAURANT_ID }).first();
    if (demoRest) {
      const existingCount = await knex('hotel_employees')
        .where({ restaurant_id: DEMO_RESTAURANT_ID })
        .count<{ cnt: string | number }[]>('id as cnt')
        .first();
      if (Number(existingCount?.cnt || 0) === 0) {
        const now = new Date().toISOString();
        await knex('hotel_employees').insert(
          DEMO_HOTEL_EMPLOYEES.map((emp) => ({
            ...emp,
            restaurant_id: DEMO_RESTAURANT_ID,
            linked_user_id: null,
            linked_member_id: null,
            created_at: now,
            updated_at: now,
          })),
        );
      }
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('hotel_payroll_entries')) {
    const hasEmployeeId = await knex.schema.hasColumn('hotel_payroll_entries', 'employee_id');
    if (hasEmployeeId) {
      await knex.schema.alterTable('hotel_payroll_entries', (table) => {
        table.dropColumn('employee_id');
      });
    }
  }
  if (await knex.schema.hasTable('hotel_employees')) {
    await knex.schema.dropTable('hotel_employees');
  }
  if (await knex.schema.hasTable('restaurant_members')) {
    const hasScope = await knex.schema.hasColumn('restaurant_members', 'entity_scope');
    if (hasScope) {
      await knex.schema.alterTable('restaurant_members', (table) => {
        table.dropColumn('entity_scope');
      });
    }
  }
}
