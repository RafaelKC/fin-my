using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinMy.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Categories : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "category_id",
                table: "recurrences",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "category_id",
                table: "entries",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "category_id",
                table: "card_purchases",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "categories",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    name_normalized = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    icon = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    color = table.Column<string>(type: "character varying(7)", maxLength: 7, nullable: false),
                    is_default = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                    archived_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    created_by = table.Column<Guid>(type: "uuid", nullable: false),
                    created_via = table.Column<string>(type: "text", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_by = table.Column<Guid>(type: "uuid", nullable: false),
                    updated_via = table.Column<string>(type: "text", nullable: false),
                    deleted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    deleted_by = table.Column<Guid>(type: "uuid", nullable: true),
                    deletion_batch_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_categories", x => x.id);
                    table.UniqueConstraint("ak_category_tenant_id_id", x => new { x.tenant_id, x.id });
                    table.CheckConstraint("ck_categories_color", "color ~ '^#[0-9A-Fa-f]{6}$'");
                    table.CheckConstraint("ck_categories_kind", "kind IN ('income', 'expense')");
                    table.ForeignKey(
                        name: "fk_categories_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenants",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_recurrences_tenant_id_category_id",
                table: "recurrences",
                columns: new[] { "tenant_id", "category_id" });

            migrationBuilder.CreateIndex(
                name: "ix_entries_tenant_id_category_id",
                table: "entries",
                columns: new[] { "tenant_id", "category_id" });

            migrationBuilder.CreateIndex(
                name: "ix_card_purchases_tenant_id_category_id",
                table: "card_purchases",
                columns: new[] { "tenant_id", "category_id" });

            migrationBuilder.CreateIndex(
                name: "ix_categories_tenant_id_kind_name_normalized",
                table: "categories",
                columns: new[] { "tenant_id", "kind", "name_normalized" },
                unique: true,
                filter: "deleted_at IS NULL");

            migrationBuilder.CreateIndex(
                name: "ux_categories_default_per_kind",
                table: "categories",
                columns: new[] { "tenant_id", "kind" },
                unique: true,
                filter: "is_default AND deleted_at IS NULL");

            // Categorias padrão de todo Espaço existente e os lançamentos atuais nelas (entradas → Entrada; saídas e compras → Saída).
            migrationBuilder.Sql("""
                INSERT INTO categories (id, tenant_id, name, name_normalized, kind, icon, color, is_default, created_at, created_by, created_via, updated_at, updated_by, updated_via)
                SELECT gen_random_uuid(), t.id, d.name, d.normalized, d.kind, d.icon, d.color, true, now(),
                       '00000000-0000-0000-0000-000000000001', 'system', now(), '00000000-0000-0000-0000-000000000001', 'system'
                FROM tenants t
                CROSS JOIN (VALUES ('Entrada', 'entrada', 'income', 'trending-up', '#2E7D32'),
                                   ('Saída', 'saida', 'expense', 'trending-down', '#C62828')) AS d(name, normalized, kind, icon, color);

                UPDATE entries e SET category_id = c.id
                FROM categories c
                WHERE c.tenant_id = e.tenant_id AND c.is_default
                  AND c.kind = CASE WHEN e.kind = 'income' THEN 'income' ELSE 'expense' END;

                UPDATE card_purchases p SET category_id = c.id
                FROM categories c
                WHERE c.tenant_id = p.tenant_id AND c.is_default AND c.kind = 'expense';

                UPDATE recurrences r SET category_id = c.id
                FROM categories c
                WHERE c.tenant_id = r.tenant_id AND c.is_default
                  AND c.kind = CASE WHEN r.kind = 'income' THEN 'income' ELSE 'expense' END;
                """);

            migrationBuilder.AddForeignKey(
                name: "fk_card_purchases_category_tenant_id_category_id",
                table: "card_purchases",
                columns: new[] { "tenant_id", "category_id" },
                principalTable: "categories",
                principalColumns: new[] { "tenant_id", "id" },
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_entries_categories_tenant_id_category_id",
                table: "entries",
                columns: new[] { "tenant_id", "category_id" },
                principalTable: "categories",
                principalColumns: new[] { "tenant_id", "id" },
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_recurrences_categories_tenant_id_category_id",
                table: "recurrences",
                columns: new[] { "tenant_id", "category_id" },
                principalTable: "categories",
                principalColumns: new[] { "tenant_id", "id" },
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_card_purchases_category_tenant_id_category_id",
                table: "card_purchases");

            migrationBuilder.DropForeignKey(
                name: "fk_entries_categories_tenant_id_category_id",
                table: "entries");

            migrationBuilder.DropForeignKey(
                name: "fk_recurrences_categories_tenant_id_category_id",
                table: "recurrences");

            migrationBuilder.DropTable(
                name: "categories");

            migrationBuilder.DropIndex(
                name: "ix_recurrences_tenant_id_category_id",
                table: "recurrences");

            migrationBuilder.DropIndex(
                name: "ix_entries_tenant_id_category_id",
                table: "entries");

            migrationBuilder.DropIndex(
                name: "ix_card_purchases_tenant_id_category_id",
                table: "card_purchases");

            migrationBuilder.DropColumn(
                name: "category_id",
                table: "recurrences");

            migrationBuilder.DropColumn(
                name: "category_id",
                table: "entries");

            migrationBuilder.DropColumn(
                name: "category_id",
                table: "card_purchases");
        }
    }
}
