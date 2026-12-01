using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FinMy.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class UserPreferences : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "date_format",
                table: "users",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "dd/MM/yyyy");

            migrationBuilder.AddColumn<string>(
                name: "decimal_separator",
                table: "users",
                type: "character varying(5)",
                maxLength: 5,
                nullable: false,
                defaultValue: "comma");

            migrationBuilder.AddColumn<string>(
                name: "language",
                table: "users",
                type: "character varying(5)",
                maxLength: 5,
                nullable: false,
                defaultValue: "pt-BR");

            migrationBuilder.AddCheckConstraint(
                name: "ck_users_date_format",
                table: "users",
                sql: "date_format IN ('dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_users_decimal_separator",
                table: "users",
                sql: "decimal_separator IN ('comma', 'dot')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_users_language",
                table: "users",
                sql: "language IN ('pt-BR', 'en')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_users_date_format",
                table: "users");

            migrationBuilder.DropCheckConstraint(
                name: "ck_users_decimal_separator",
                table: "users");

            migrationBuilder.DropCheckConstraint(
                name: "ck_users_language",
                table: "users");

            migrationBuilder.DropColumn(
                name: "date_format",
                table: "users");

            migrationBuilder.DropColumn(
                name: "decimal_separator",
                table: "users");

            migrationBuilder.DropColumn(
                name: "language",
                table: "users");
        }
    }
}
