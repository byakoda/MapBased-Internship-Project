/*using System.Data;
using Microsoft.Extensions.Configuration;
using Npgsql;
using Basarsoft.Api.Entity;
using Basarsoft.Api.Interfaces;
using Basarsoft.Api.Models;

namespace Basarsoft.Api.services
{
    public class AdoGeometryService : IGeometryService
    {
        private readonly string _connString;

        public AdoGeometryService(IConfiguration cfg)
        {
            _connString = cfg.GetConnectionString("Default")
                ?? throw new InvalidOperationException("ConnectionStrings:Default is missing.");
        }


        private NpgsqlConnection OpenConn()
        {
            var conn = new NpgsqlConnection(_connString);
            conn.Open();
            return conn;
        }

        private static Geometry MapRow(IDataRecord r)
        {
            return new Geometry
            {
                Id   = r.GetInt32(r.GetOrdinal("Id")),
                Name = r.GetString(r.GetOrdinal("Name")),
                WKT  = r.GetString(r.GetOrdinal("WKT")),
                Type = r.GetInt32(r.GetOrdinal("Type")),
            };
        }

        private static void AddCommonParams(NpgsqlCommand cmd, string name, string wkt, int type)
        {
            cmd.Parameters.AddWithValue("name", name);
            cmd.Parameters.AddWithValue("wkt",  wkt);
            cmd.Parameters.AddWithValue("type", type);
        }


        public IEnumerable<Geometry> GetAll(GeometryType? type)
        {
            using var conn = OpenConn();
            using var cmd  = conn.CreateCommand();

            if (type.HasValue)
            {
                cmd.CommandText = @"
                    SELECT ""Id"", ""Name"", ""WKT"", ""Type""
                    FROM public.""Geometries""
                    WHERE ""Type"" = @type
                    ORDER BY ""Id"" DESC;";
                cmd.Parameters.AddWithValue("type", (int)type.Value);
            }
            else
            {
                cmd.CommandText = @"
                    SELECT ""Id"", ""Name"", ""WKT"", ""Type""
                    FROM public.""Geometries""
                    ORDER BY ""Id"" DESC;";
            }

            using var rd = cmd.ExecuteReader();
            var list = new List<Geometry>();
            while (rd.Read()) list.Add(MapRow(rd));
            return list;
        }

        public Geometry? GetById(int id)
        {
            using var conn = OpenConn();
            using var cmd  = conn.CreateCommand();
            cmd.CommandText = @"
                SELECT ""Id"", ""Name"", ""WKT"", ""Type""
                FROM public.""Geometries""
                WHERE ""Id"" = @id;";
            cmd.Parameters.AddWithValue("id", id);

            using var rd = cmd.ExecuteReader();
            if (!rd.Read()) return null;
            return MapRow(rd);
        }

        public Geometry Add(CreateGeometryDto dto)
        {
            if (dto is null) throw new ArgumentException("Payload is null.");
            if (string.IsNullOrWhiteSpace(dto.Name)) throw new ArgumentException("Name is required.");
            if (string.IsNullOrWhiteSpace(dto.WKT))  throw new ArgumentException("WKT is required.");

            // dto.Type varsa kullan; yoksa 0/1/2'yi WKT başına göre kaba sınıflandır
            int type = (int)(dto.Type ?? GuessTypeFromWkt(dto.WKT));

            using var conn = OpenConn();
            using var cmd  = conn.CreateCommand();
            cmd.CommandText = @"
                INSERT INTO public.""Geometries"" (""Name"", ""WKT"", ""Type"", ""Geom"")
                VALUES (@name, @wkt, @type, ST_SetSRID(ST_GeomFromText(@wkt), 4326))
                RETURNING ""Id"", ""Name"", ""WKT"", ""Type"";";
            AddCommonParams(cmd, dto.Name!, dto.WKT!, type);

            using var rd = cmd.ExecuteReader();
            rd.Read();
            return MapRow(rd);
        }

        public IEnumerable<Geometry> AddRange(List<CreateGeometryDto> dtos)
        {
            if (dtos is null || dtos.Count == 0)
                throw new ArgumentException("At least one item required.");

            using var conn = OpenConn();
            using var tx   = conn.BeginTransaction();

            try
            {
                var results = new List<Geometry>();
                foreach (var dto in dtos)
                {
                    if (dto is null) continue;
                    if (string.IsNullOrWhiteSpace(dto.Name) || string.IsNullOrWhiteSpace(dto.WKT))
                        throw new ArgumentException("Name and WKT are required.");

                    int type = (int)(dto.Type ?? GuessTypeFromWkt(dto.WKT));

                    using var cmd = conn.CreateCommand();
                    cmd.Transaction = tx;
                    cmd.CommandText = @"
                        INSERT INTO public.""Geometries"" (""Name"", ""WKT"", ""Type"", ""Geom"")
                        VALUES (@name, @wkt, @type, ST_SetSRID(ST_GeomFromText(@wkt), 4326))
                        RETURNING ""Id"", ""Name"", ""WKT"", ""Type"";";
                    AddCommonParams(cmd, dto.Name!, dto.WKT!, type);

                    using var rd = cmd.ExecuteReader();
                    rd.Read();
                    results.Add(MapRow(rd));
                }

                tx.Commit();
                return results;
            }
            catch
            {
                tx.Rollback();
                throw;
            }
        }

        public Geometry? Update(int id, UpdateGeometryDto dto)
        {
            using var conn = OpenConn();

            // önce var mı?
            Geometry? existing = null;
            using (var check = conn.CreateCommand())
            {
                check.CommandText = @"
                    SELECT ""Id"", ""Name"", ""WKT"", ""Type""
                    FROM public.""Geometries""
                    WHERE ""Id"" = @id;";
                check.Parameters.AddWithValue("id", id);
                using var rd = check.ExecuteReader();
                if (rd.Read()) existing = MapRow(rd);
            }
            if (existing is null) return null;

            // yeni değerleri hazırla
            var newName = string.IsNullOrWhiteSpace(dto.Name) ? existing.Name : dto.Name!;
            var newWkt  = string.IsNullOrWhiteSpace(dto.WKT)  ? existing.WKT  : dto.WKT!;
            var newType = dto.Type ?? existing.Type;

            using var cmd = conn.CreateCommand();
            cmd.CommandText = @"
                UPDATE public.""Geometries""
                SET ""Name"" = @name,
                    ""WKT""  = @wkt,
                    ""Type"" = @type,
                    ""Geom"" = CASE 
                                WHEN @wkt IS NOT NULL AND length(trim(@wkt)) > 0
                                THEN ST_SetSRID(ST_GeomFromText(@wkt), 4326)
                                ELSE ""Geom""
                              END
                WHERE ""Id"" = @id
                RETURNING ""Id"", ""Name"", ""WKT"", ""Type"";";
            cmd.Parameters.AddWithValue("id",   id);
            AddCommonParams(cmd, newName, newWkt, newType);

            using var rdu = cmd.ExecuteReader();
            rdu.Read();
            return MapRow(rdu);
        }

        public bool Delete(int id)
        {
            using var conn = OpenConn();
            using var cmd  = conn.CreateCommand();
            cmd.CommandText = @"DELETE FROM public.""Geometries"" WHERE ""Id"" = @id;";
            cmd.Parameters.AddWithValue("id", id);
            var affected = cmd.ExecuteNonQuery();
            return affected > 0;
        }


        private static GeometryType GuessTypeFromWkt(string wkt)
        {
            var u = wkt.Trim().ToUpperInvariant();
            if (u.StartsWith("POINT")) return GeometryType.Point;
            if (u.StartsWith("LINESTRING")) return GeometryType.LineString;
            if (u.StartsWith("POLYGON")) return GeometryType.Polygon;
            return GeometryType.Point;
        }
    }
}*/