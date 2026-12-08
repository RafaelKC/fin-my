using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinMy.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ChargeItemsAndPix : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "pix_city",
                table: "users",
                type: "character varying(15)",
                maxLength: 15,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "pix_key",
                table: "users",
                type: "character varying(77)",
                maxLength: 77,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "pix_name",
                table: "users",
                type: "character varying(25)",
                maxLength: 25,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "charged_by_entry_id",
                table: "entries",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "charged_by_entry_id",
                table: "card_purchases",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_entries_tenant_id_charged_by_entry_id",
                table: "entries",
                columns: new[] { "tenant_id", "charged_by_entry_id" },
                filter: "charged_by_entry_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_card_purchases_tenant_id_charged_by_entry_id",
                table: "card_purchases",
                columns: new[] { "tenant_id", "charged_by_entry_id" },
                filter: "charged_by_entry_id IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_entries_tenant_id_charged_by_entry_id",
                table: "entries");

            migrationBuilder.DropIndex(
                name: "ix_card_purchases_tenant_id_charged_by_entry_id",
                table: "card_purchases");

            migrationBuilder.DropColumn(
                name: "pix_city",
                table: "users");

            migrationBuilder.DropColumn(
                name: "pix_key",
                table: "users");

            migrationBuilder.DropColumn(
                name: "pix_name",
                table: "users");

            migrationBuilder.DropColumn(
                name: "charged_by_entry_id",
                table: "entries");

            migrationBuilder.DropColumn(
                name: "charged_by_entry_id",
                table: "card_purchases");
        }
    }
}
