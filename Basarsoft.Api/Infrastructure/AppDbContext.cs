using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.Extensions.Configuration;
using Basarsoft.Api.Entity;
using Basarsoft.Api.Rules;
using System;
using System.IO;

namespace Basarsoft.Api.Infrastructure
{
    public class AppDbContext : DbContext
    {
        public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

        public DbSet<Geometry> Geometries => Set<Geometry>();
        public DbSet<PlacementRule> PlacementRules => Set<PlacementRule>();
        public DbSet<CategoryCombinationRule> CategoryCombinationRules => Set<CategoryCombinationRule>();

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<Geometry>(b =>
            {
                b.ToTable("Geometries");
                b.HasKey(x => x.Id);

                b.Property(x => x.Id).ValueGeneratedOnAdd();

                b.Property(x => x.Name)
                 .IsRequired()
                 .HasMaxLength(50);

                b.Property(x => x.Type).IsRequired();

                // Point alt türü
                b.Property(x => x.Category)
                 .HasMaxLength(40);

                // 🔸 Geom -> PostGIS geometry kolonu
                b.Property(x => x.Geom)
                 .HasColumnType("geometry")   // SRID kullanacaksan: .HasSrid(4326)
                 .IsRequired();
            });

            modelBuilder.Entity<PlacementRule>(b =>
            {
                b.ToTable("PlacementRules");
                b.HasKey(x => x.Id);
                b.Property(x => x.Id).ValueGeneratedOnAdd();
                b.Property(x => x.TargetType).IsRequired();
                b.Property(x => x.AllowedCategoriesJson).HasColumnName("AllowedCategories").HasMaxLength(1024);
                b.Property(x => x.DeniedCategoriesJson).HasColumnName("DeniedCategories").HasMaxLength(1024);
            });

            modelBuilder.Entity<CategoryCombinationRule>(b =>
            {
                b.ToTable("CategoryCombinationRules");
                b.HasKey(x => x.Id);
                b.Property(x => x.Id).ValueGeneratedOnAdd();
                b.Property(x => x.PointCategory).IsRequired().HasMaxLength(50);
                b.Property(x => x.TargetCategory).IsRequired().HasMaxLength(50);
                b.Property(x => x.IsForbidden).IsRequired();
            });
        }
    }

    // dotnet ef için design-time factory
    public class AppDbContextFactory : IDesignTimeDbContextFactory<AppDbContext>
    {
        public AppDbContext CreateDbContext(string[] args)
        {
            var basePath = Directory.GetCurrentDirectory();
            if (!File.Exists(Path.Combine(basePath, "appsettings.json")))
                basePath = AppContext.BaseDirectory;

            var environment = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT")
                             ?? Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT")
                             ?? "Development";

            var config = new ConfigurationBuilder()
                .SetBasePath(basePath)
                .AddJsonFile("appsettings.json", optional: false)
                .AddJsonFile($"appsettings.{environment}.json", optional: true)
                .AddEnvironmentVariables()
                .Build();

            var conn = config.GetConnectionString("DefaultConnection");
            if (string.IsNullOrWhiteSpace(conn))
                throw new InvalidOperationException("Design-time: ConnectionStrings:DefaultConnection bulunamadı.");

            var ob = new DbContextOptionsBuilder<AppDbContext>();
            // 🔸 NTS desteği
            ob.UseNpgsql(conn, o => o.UseNetTopologySuite());

            return new AppDbContext(ob.Options);
        }
    }
}
