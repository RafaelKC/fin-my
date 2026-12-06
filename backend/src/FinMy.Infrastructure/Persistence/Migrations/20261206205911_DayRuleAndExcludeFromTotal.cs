using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinMy.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DayRuleAndExcludeFromTotal : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "exclude_from_total",
                table: "wallets",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "day_rule",
                table: "recurrences",
                type: "text",
                nullable: false,
                defaultValue: "fixed");

            migrationBuilder.AddCheckConstraint(
                name: "ck_recurrences_day_rule",
                table: "recurrences",
                sql: "day_rule IN ('fixed', 'last_day', 'last_business_day', 'business_day')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_recurrences_day_rule",
                table: "recurrences");

            migrationBuilder.DropColumn(
                name: "exclude_from_total",
                table: "wallets");

            migrationBuilder.DropColumn(
                name: "day_rule",
                table: "recurrences");
        }
    }
}
