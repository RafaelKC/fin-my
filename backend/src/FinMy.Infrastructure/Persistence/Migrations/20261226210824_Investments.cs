using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinMy.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Investments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_recurrences_kind",
                table: "recurrences");

            migrationBuilder.DropCheckConstraint(
                name: "ck_recurrences_target",
                table: "recurrences");

            migrationBuilder.AddColumn<long>(
                name: "goal_cents",
                table: "wallets",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "goal_date",
                table: "wallets",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "investment_type",
                table: "wallets",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "recurrence_id",
                table: "transfers",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "recurrence_modified",
                table: "transfers",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateOnly>(
                name: "recurrence_month",
                table: "transfers",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "status",
                table: "transfers",
                type: "text",
                nullable: false,
                defaultValue: "settled");

            migrationBuilder.AddColumn<Guid>(
                name: "investment_wallet_id",
                table: "recurrences",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "investment_movements",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    investment_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    amount_cents = table.Column<long>(type: "bigint", nullable: false),
                    movement_date = table.Column<DateOnly>(type: "date", nullable: false),
                    notes = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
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
                    table.PrimaryKey("pk_investment_movements", x => x.id);
                    table.UniqueConstraint("ak_investment_movements_tenant_id_id", x => new { x.tenant_id, x.id });
                    table.CheckConstraint("ck_investment_movements_amount_cents", "amount_cents <= 999999999 AND (amount_cents > 0 OR (kind = 'valuation' AND amount_cents >= 0))");
                    table.CheckConstraint("ck_investment_movements_kind", "kind IN ('contribution', 'withdrawal', 'valuation')");
                    table.CheckConstraint("ck_investment_movements_movement_date", "movement_date BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'");
                    table.ForeignKey(
                        name: "fk_investment_movements_tenant_tenant_id",
                        column: x => x.tenant_id,
                        principalTable: "tenants",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_investment_movements_wallet_tenant_id_investment_id",
                        columns: x => new { x.tenant_id, x.investment_id },
                        principalTable: "wallets",
                        principalColumns: new[] { "tenant_id", "id" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.AddCheckConstraint(
                name: "ck_wallets_goal",
                table: "wallets",
                sql: "(goal_cents IS NULL AND goal_date IS NULL) OR (goal_cents > 0 AND goal_cents <= 999999999)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_wallets_investment_rules",
                table: "wallets",
                sql: "investment_type IS NULL OR (exclude_from_total AND NOT is_primary)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_wallets_investment_type",
                table: "wallets",
                sql: "investment_type IS NULL OR investment_type IN ('reserve', 'fixed_income', 'stocks_funds', 'other')");

            migrationBuilder.CreateIndex(
                name: "ix_transfers_tenant_id_recurrence_id_recurrence_month",
                table: "transfers",
                columns: new[] { "tenant_id", "recurrence_id", "recurrence_month" },
                unique: true,
                filter: "deleted_at IS NULL AND recurrence_id IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_transfers_recurrence",
                table: "transfers",
                sql: "(recurrence_id IS NULL) = (recurrence_month IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_transfers_status",
                table: "transfers",
                sql: "status IN ('planned', 'settled')");

            migrationBuilder.CreateIndex(
                name: "ix_recurrences_tenant_id_investment_wallet_id",
                table: "recurrences",
                columns: new[] { "tenant_id", "investment_wallet_id" });

            migrationBuilder.AddCheckConstraint(
                name: "ck_recurrences_kind",
                table: "recurrences",
                sql: "kind IN ('income', 'expense', 'card_purchase', 'investment_contribution')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_recurrences_target",
                table: "recurrences",
                sql: "(kind = 'card_purchase' AND credit_card_id IS NOT NULL AND wallet_id IS NULL AND reference_month_rule IS NULL AND investment_wallet_id IS NULL) OR (kind = 'investment_contribution' AND wallet_id IS NOT NULL AND investment_wallet_id IS NOT NULL AND credit_card_id IS NULL AND reference_month_rule IS NULL) OR (kind IN ('income', 'expense') AND wallet_id IS NOT NULL AND credit_card_id IS NULL AND reference_month_rule IS NOT NULL AND investment_wallet_id IS NULL)");

            migrationBuilder.CreateIndex(
                name: "ix_investment_movements_tenant_id_investment_id_movement_date",
                table: "investment_movements",
                columns: new[] { "tenant_id", "investment_id", "movement_date" });

            migrationBuilder.AddForeignKey(
                name: "fk_recurrences_wallet_tenant_id_investment_wallet_id",
                table: "recurrences",
                columns: new[] { "tenant_id", "investment_wallet_id" },
                principalTable: "wallets",
                principalColumns: new[] { "tenant_id", "id" },
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_transfers_recurrences_tenant_id_recurrence_id",
                table: "transfers",
                columns: new[] { "tenant_id", "recurrence_id" },
                principalTable: "recurrences",
                principalColumns: new[] { "tenant_id", "id" },
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_recurrences_wallet_tenant_id_investment_wallet_id",
                table: "recurrences");

            migrationBuilder.DropForeignKey(
                name: "fk_transfers_recurrences_tenant_id_recurrence_id",
                table: "transfers");

            migrationBuilder.DropTable(
                name: "investment_movements");

            migrationBuilder.DropCheckConstraint(
                name: "ck_wallets_goal",
                table: "wallets");

            migrationBuilder.DropCheckConstraint(
                name: "ck_wallets_investment_rules",
                table: "wallets");

            migrationBuilder.DropCheckConstraint(
                name: "ck_wallets_investment_type",
                table: "wallets");

            migrationBuilder.DropIndex(
                name: "ix_transfers_tenant_id_recurrence_id_recurrence_month",
                table: "transfers");

            migrationBuilder.DropCheckConstraint(
                name: "ck_transfers_recurrence",
                table: "transfers");

            migrationBuilder.DropCheckConstraint(
                name: "ck_transfers_status",
                table: "transfers");

            migrationBuilder.DropIndex(
                name: "ix_recurrences_tenant_id_investment_wallet_id",
                table: "recurrences");

            migrationBuilder.DropCheckConstraint(
                name: "ck_recurrences_kind",
                table: "recurrences");

            migrationBuilder.DropCheckConstraint(
                name: "ck_recurrences_target",
                table: "recurrences");

            migrationBuilder.DropColumn(
                name: "goal_cents",
                table: "wallets");

            migrationBuilder.DropColumn(
                name: "goal_date",
                table: "wallets");

            migrationBuilder.DropColumn(
                name: "investment_type",
                table: "wallets");

            migrationBuilder.DropColumn(
                name: "recurrence_id",
                table: "transfers");

            migrationBuilder.DropColumn(
                name: "recurrence_modified",
                table: "transfers");

            migrationBuilder.DropColumn(
                name: "recurrence_month",
                table: "transfers");

            migrationBuilder.DropColumn(
                name: "status",
                table: "transfers");

            migrationBuilder.DropColumn(
                name: "investment_wallet_id",
                table: "recurrences");

            migrationBuilder.AddCheckConstraint(
                name: "ck_recurrences_kind",
                table: "recurrences",
                sql: "kind IN ('income', 'expense', 'card_purchase')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_recurrences_target",
                table: "recurrences",
                sql: "(kind = 'card_purchase' AND credit_card_id IS NOT NULL AND wallet_id IS NULL AND reference_month_rule IS NULL) OR (kind <> 'card_purchase' AND wallet_id IS NOT NULL AND credit_card_id IS NULL AND reference_month_rule IS NOT NULL)");
        }
    }
}
