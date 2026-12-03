using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinMy.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PlannedCardItems : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "planned_card_items",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    credit_card_id = table.Column<Guid>(type: "uuid", nullable: false),
                    invoice_id = table.Column<Guid>(type: "uuid", nullable: false),
                    description = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    description_normalized = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    amount_cents = table.Column<long>(type: "bigint", nullable: false),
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
                    table.PrimaryKey("pk_planned_card_items", x => x.id);
                    table.UniqueConstraint("ak_planned_card_items_tenant_id_id", x => new { x.tenant_id, x.id });
                    table.CheckConstraint("ck_planned_card_items_amount_cents", "amount_cents > 0 AND amount_cents <= 999999999");
                    table.ForeignKey(
                        name: "fk_planned_card_items_credit_cards_tenant_id_credit_card_id",
                        columns: x => new { x.tenant_id, x.credit_card_id },
                        principalTable: "credit_cards",
                        principalColumns: new[] { "tenant_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_planned_card_items_invoices_tenant_id_invoice_id_credit_car",
                        columns: x => new { x.tenant_id, x.invoice_id, x.credit_card_id },
                        principalTable: "invoices",
                        principalColumns: new[] { "tenant_id", "id", "credit_card_id" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_planned_card_items_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenants",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_planned_card_items_tenant_id_credit_card_id_description_nor",
                table: "planned_card_items",
                columns: new[] { "tenant_id", "credit_card_id", "description_normalized" });

            migrationBuilder.CreateIndex(
                name: "ix_planned_card_items_tenant_id_invoice_id",
                table: "planned_card_items",
                columns: new[] { "tenant_id", "invoice_id" });

            migrationBuilder.CreateIndex(
                name: "ix_planned_card_items_tenant_id_invoice_id_credit_card_id",
                table: "planned_card_items",
                columns: new[] { "tenant_id", "invoice_id", "credit_card_id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "planned_card_items");
        }
    }
}
