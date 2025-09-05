using Microsoft.EntityFrameworkCore;
using Basarsoft.Api.Infrastructure;
using Basarsoft.Api.Infrastructure.Repositories;
using Basarsoft.Api.Interfaces;
using Basarsoft.Api.Services;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization; // JSON enum/string ayarı için
using Basarsoft.Api.Rules;
using Basarsoft.Api.Entity;

var builder = WebApplication.CreateBuilder(args);
var corsPolicy = "_frontend";
builder.Services.AddCors(o => o.AddPolicy(corsPolicy, p =>
    p.WithOrigins("http://localhost:5173") // Vite dev server
     .AllowAnyHeader()
     .AllowAnyMethod()
));

// Konfig
builder.Configuration
    .SetBasePath(AppContext.BaseDirectory)
    .AddJsonFile("appsettings.json", optional: false, reloadOnChange: true)
    .AddJsonFile($"appsettings.{builder.Environment.EnvironmentName}.json", optional: true, reloadOnChange: true)
    .AddEnvironmentVariables();

// JSON: enum'ları string yaz, referans döngülerini engelle
builder.Services
    .AddControllers()
    .AddJsonOptions(o =>
    {
        o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
        o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    });


builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

// DbContext + NTS
var connStr = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("ConnectionStrings:DefaultConnection is missing.");
builder.Services.AddDbContext<AppDbContext>(opt =>
{
    opt.UseNpgsql(connStr, o => o.UseNetTopologySuite());
});

// UoW & Generic Repository
builder.Services.AddScoped<IUnitOfWork, UnitOfWork>();
builder.Services.AddScoped(typeof(IGenericRepository<>), typeof(GenericRepository<>));

// IGeometryService kablosu UoW implementasyonuna
builder.Services.AddScoped<IGeometryService, UowGeometryService>();

var app = builder.Build();

// Otomatik migration (isteğe bağlı)
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.Migrate();
}

// Not: Kurallar tamamen koddan (PlacementRuleDefaults) yönetiliyor; DB seeding kaldırıldı.

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors(corsPolicy);
app.UseAuthorization();
app.MapControllers();
app.Run();
